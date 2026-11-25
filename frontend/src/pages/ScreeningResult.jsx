import { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle, 
  ArrowLeft, 
  RotateCcw,
  User,
  Calendar,
  FileCheck,
  Clock,
  Sparkles,
  Info,
  ShieldAlert,
  RefreshCw
} from 'lucide-react';
import { getScreeningById, updateScreening, getPendingScreenings } from '../services/storage.js';
import { subscribeSyncStatus, triggerManualSync, notifySyncQueueUpdated } from '../services/syncService.js';
import { evaluateEdgeRisk } from '../services/edgeScorer.js';
import { predictScreening } from '../services/api.js';
import { getAuthToken, isAuthenticated } from '../services/auth.js';
import PatientAttachments from '../components/PatientAttachments';
import './ScreeningResult.css';

const ScreeningResult = () => {
  const location = useLocation();
  const initialPatientData = location.state?.patientData;
  const initialRecordId = location.state?.recordId || initialPatientData?.id || initialPatientData?.localId;

  const [record, setRecord] = useState(initialPatientData || null);
  const [prediction, setPrediction] = useState(() => {
    if (initialPatientData?.prediction) {
      return initialPatientData.prediction;
    }
    if (initialPatientData) {
      return evaluateEdgeRisk(initialPatientData);
    }
    return null;
  });

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState(null);

  const recordRef = useRef(record);
  const predictionRef = useRef(prediction);

  useEffect(() => {
    recordRef.current = record;
  }, [record]);

  useEffect(() => {
    predictionRef.current = prediction;
  }, [prediction]);

  const patientData = record || initialPatientData;
  const recordId = initialRecordId || patientData?.id || patientData?.localId;

  const rawPatientId = patientData?.patient_id || patientData?.patientId || null;
  const isRegisteredPatient = Boolean(
    rawPatientId &&
    rawPatientId !== 'P-UNKNOWN-LOCAL' &&
    !rawPatientId.startsWith('scr_tx_') &&
    patientData?.queue_status !== 'identity_unresolved' &&
    patientData?.identity_status !== 'identity_unresolved'
  );

  // Patient display metadata
  const patientMeta = {
    patientId: rawPatientId,
    displayPatientId: isRegisteredPatient ? rawPatientId : 'Unresolved (Saved Locally)',
    serverScreeningId: patientData?.server_screening_id || prediction?.meta?.screeningId || null,
    age: patientData?.age || 50,
    gender: patientData?.gender ? patientData.gender.charAt(0).toUpperCase() + patientData.gender.slice(1) : "Female",
    date: patientData?.submittedAt || patientData?.timestamp || patientData?.created_at
      ? new Date(patientData.submittedAt || patientData.timestamp || patientData.created_at).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
      : "Today"
  };

  // Determine if result is authoritative server prediction or provisional edge evaluation
  const isAuthoritative = Boolean(
    (record?.prediction_source === 'server' || prediction?.meta?.source === 'server') ||
    (
      prediction &&
      prediction.meta &&
      prediction.meta.source !== 'edge' &&
      !prediction.meta.explanationPending &&
      (prediction.meta.screeningId || patientMeta.serverScreeningId)
    )
  );

  // Derive overall clinical risk status across all disease assessments
  const calculateOverallStatus = (pred) => {
    if (!pred) return 'Unknown';
    const levels = [
      pred.hypertension?.riskLevel,
      pred.diabetes?.riskLevel,
      pred.cvd?.riskLevel
    ].filter(Boolean);

    if (levels.includes('High')) return 'High Risk';
    if (levels.includes('Medium')) return 'Medium Risk';
    if (levels.includes('Low')) return 'Low Risk';
    return 'Assessed';
  };

  const overallStatus = calculateOverallStatus(prediction);

  // Subscribe to background sync updates for offline-to-online reactive replacement
  useEffect(() => {
    let isMounted = true;

    // 1. Initial lookup from IndexedDB
    const loadRecord = async () => {
      let storedRecord = null;
      if (recordId) {
        storedRecord = await getScreeningById(recordId);
      } else {
        const pending = await getPendingScreenings();
        if (pending && pending.length > 0) {
          storedRecord = pending[0];
        }
      }

      if (!isMounted || !storedRecord) return;
      setRecord(storedRecord);

      // Prevent overwriting authoritative server prediction with an edge estimate
      const currentPred = predictionRef.current;
      const hasAuthPred = currentPred && currentPred.meta?.source !== 'edge' && !currentPred.meta?.explanationPending;
      const isStoredEdge = storedRecord.prediction_source === 'edge' || storedRecord.prediction?.meta?.source === 'edge';
      if (storedRecord.prediction && (!hasAuthPred || !isStoredEdge)) {
        setPrediction(storedRecord.prediction);
      }

      // Check if this record already has a server screening ID but needs an authoritative prediction
      const candScreeningId = storedRecord.server_screening_id || storedRecord.payload?.server_screening_id;
      const needsPred = !storedRecord.prediction || storedRecord.prediction_source === 'edge' || storedRecord.prediction?.meta?.source === 'edge';

      if (candScreeningId && needsPred && navigator.onLine && isAuthenticated()) {
        const token = getAuthToken();
        setIsSyncing(true);
        setSyncMessage('Fetching authoritative server prediction...');
        try {
          const serverPred = await predictScreening(candScreeningId, token);
          if (isMounted && serverPred) {
            if (serverPred.meta) {
              serverPred.meta.source = 'server';
              serverPred.meta.screeningId = candScreeningId;
            }
            setPrediction(serverPred);
            await updateScreening(storedRecord.id, {
              prediction: serverPred,
              prediction_source: 'server',
              queue_status: 'synced',
              syncStatus: 'synced',
              server_screening_id: candScreeningId
            });
            notifySyncQueueUpdated({ type: 'record_synced', recordId: storedRecord.id });
            setIsSyncing(false);
            setSyncMessage('Authoritative server prediction loaded.');
          }
        } catch (err) {
          if (isMounted) {
            setIsSyncing(false);
            console.warn('[ScreeningResult] Direct server prediction fetch error:', err.message);
          }
        }
      }
    };

    loadRecord().catch((err) => {
      console.warn('[ScreeningResult] Initial record load error:', err);
    });

    // 2. Real-time sync event subscriber
    const unsubscribe = subscribeSyncStatus((event) => {
      if (!isMounted) return;
      const currentRecord = recordRef.current;

      if (event.type === 'record_syncing') {
        if (event.recordId === recordId || event.recordId === currentRecord?.id) {
          setIsSyncing(true);
          setSyncMessage('Synchronizing screening with server for authoritative prediction...');
        }
      } else if (event.type === 'record_synced') {
        const matchesRecord = event.recordId && (event.recordId === recordId || event.recordId === currentRecord?.id);
        const matchesPatient = event.patientId && (
          event.patientId === patientMeta.patientId ||
          event.patientId === currentRecord?.server_patient_id ||
          event.patientId === currentRecord?.patient_id
        );
        const matchesScreening = event.screeningId && (
          event.screeningId === patientMeta.serverScreeningId ||
          event.screeningId === currentRecord?.server_screening_id
        );

        if (matchesRecord || matchesPatient || matchesScreening) {
          setIsSyncing(false);
          setSyncMessage('Authoritative server prediction received!');
          if (event.prediction) {
            setPrediction(event.prediction);
          }
          const targetId = recordId || event.recordId || currentRecord?.id;
          if (targetId) {
            getScreeningById(targetId).then((rec) => {
              if (isMounted && rec) {
                setRecord(rec);
                if (rec.prediction) setPrediction(rec.prediction);
              }
            });
          }
        }
      } else if (event.type === 'record_failed') {
        if (event.recordId === recordId || event.recordId === currentRecord?.id) {
          setIsSyncing(false);
          setSyncMessage(`Sync pending retry: ${event.error}`);
        }
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [recordId, patientMeta.patientId, patientMeta.serverScreeningId]);

  const getRiskBadge = (level) => {
    if (level === 'High') {
      return (
        <span className="badge-risk badge-high">
          <AlertTriangle size={14} /> High Risk
        </span>
      );
    }
    if (level === 'Medium') {
      return (
        <span className="badge-risk badge-medium">
          <AlertCircle size={14} /> Medium Risk
        </span>
      );
    }
    return (
      <span className="badge-risk badge-low">
        <CheckCircle2 size={14} /> Low Risk
      </span>
    );
  };

  const getBarColor = (level) => {
    if (level === 'High') return '#ef4444';
    if (level === 'Medium') return '#f59e0b';
    return '#10b981';
  };

  const handleManualSyncNow = async () => {
    setIsSyncing(true);
    setSyncMessage('Initiating sync with server...');

    try {
      const activeRecordId = recordId || record?.id || patientData?.id;
      const activeServerScreeningId = record?.server_screening_id || patientData?.server_screening_id || prediction?.meta?.screeningId;

      // If screening already exists on server, fetch authoritative prediction directly
      if (activeServerScreeningId && isAuthenticated()) {
        const token = getAuthToken();
        setSyncMessage(`Fetching prediction for server screening ${activeServerScreeningId}...`);
        const serverPred = await predictScreening(activeServerScreeningId, token);
        if (serverPred) {
          if (serverPred.meta) {
            serverPred.meta.source = 'server';
            serverPred.meta.screeningId = activeServerScreeningId;
          }
          setPrediction(serverPred);
          if (activeRecordId) {
            await updateScreening(activeRecordId, {
              prediction: serverPred,
              prediction_source: 'server',
              queue_status: 'synced',
              syncStatus: 'synced',
              server_screening_id: activeServerScreeningId
            });
            const reloaded = await getScreeningById(activeRecordId);
            if (reloaded) setRecord(reloaded);
          }
          setSyncMessage('Authoritative server prediction loaded and saved.');
          return;
        }
      }

      // Otherwise trigger manual sync queue with forceRetryFailed
      const res = await triggerManualSync(true);
      if (activeRecordId) {
        const reloaded = await getScreeningById(activeRecordId);
        if (reloaded) {
          setRecord(reloaded);
          if (reloaded.prediction && (reloaded.prediction_source === 'server' || reloaded.prediction.meta?.source === 'server')) {
            setPrediction(reloaded.prediction);
          } else if (reloaded.server_screening_id && isAuthenticated()) {
            const token = getAuthToken();
            const serverPred = await predictScreening(reloaded.server_screening_id, token);
            if (serverPred) {
              if (serverPred.meta) {
                serverPred.meta.source = 'server';
                serverPred.meta.screeningId = reloaded.server_screening_id;
              }
              setPrediction(serverPred);
              await updateScreening(activeRecordId, {
                prediction: serverPred,
                prediction_source: 'server',
                queue_status: 'synced',
                syncStatus: 'synced'
              });
            }
          }
        }
      }
      setSyncMessage(res?.syncedCount > 0 ? 'Sync completed successfully!' : 'Sync completed.');
    } catch (err) {
      console.error('[ScreeningResult] Manual sync error:', err);
      setSyncMessage(`Sync error: ${err.message}`);
    } finally {
      setIsSyncing(false);
    }
  };

  // Fallback cards if prediction not yet available
  const cards = prediction || {
    hypertension: {
      diseaseName: "Hypertension Risk",
      riskLevel: "Assessing",
      probability: null,
      method: "rule",
      factors: [],
      recommendation: "Awaiting clinical blood pressure evaluation."
    },
    diabetes: {
      diseaseName: "Diabetes Risk",
      riskLevel: "Assessing",
      probability: null,
      method: "model",
      factors: [],
      recommendation: "Awaiting glucose assessment."
    },
    cvd: {
      diseaseName: "Cardiovascular (CVD) Risk",
      riskLevel: "Assessing",
      probability: null,
      method: "model",
      factors: [],
      recommendation: "Awaiting cardiovascular triage."
    }
  };

  const meta = prediction?.meta || {};
  const reportedHistory = meta.reportedHistory || {};
  const hasReportedHistory = Boolean(
    reportedHistory.diabetes ||
    reportedHistory.hypertension ||
    reportedHistory.cvd ||
    reportedHistory.onBpMedication
  );

  return (
    <div className="result-container animate-fade-in">
      {/* Header Banner */}
      <header className="result-header">
        <div className="result-header-top">
          <Link to="/screening" className="intake-back-btn">
            <ArrowLeft size={16} /> New Screening
          </Link>
          <div className="result-badges-row">
            {isAuthoritative ? (
              <span className="badge-authoritative">
                <Sparkles size={14} /> Authoritative Server Result
              </span>
            ) : (
              <span className="badge-provisional">
                <Clock size={14} /> Provisional Offline Estimate
              </span>
            )}
            <span className={`badge-risk ${overallStatus === 'High Risk' ? 'badge-high' : overallStatus === 'Medium Risk' ? 'badge-medium' : 'badge-low'}`}>
              <AlertTriangle size={15} /> Overall Status: {overallStatus}
            </span>
          </div>
        </div>

        <div>
          <h1 className="intake-title">Screening Assessment Results</h1>
          <p className="intake-subtitle">
            Comprehensive non-communicable disease (NCD) evaluation for clinical follow-up and triage
          </p>

          <div className="result-patient-meta">
            <span><User size={16} /> <strong>Patient ID:</strong> {patientMeta.displayPatientId}</span>
            {patientMeta.serverScreeningId && (
              <span><FileCheck size={16} /> <strong>Server Screening ID:</strong> {patientMeta.serverScreeningId}</span>
            )}
            <span><strong>Age / Gender:</strong> {patientMeta.age} Years ({patientMeta.gender})</span>
            <span><Calendar size={16} /> <strong>Screened On:</strong> {patientMeta.date}</span>
          </div>
        </div>
      </header>

      {/* Clinical Risk Screening Disclaimer */}
      <div className="clinical-screening-disclaimer animate-fade-in">
        <Info size={18} className="disclaimer-icon" />
        <span>This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing.</span>
      </div>

      {/* Sync Status Progress Banner (if syncing or provisional) */}
      {!isAuthoritative && (
        <div className="result-provisional-banner animate-fade-in">
          <div className="provisional-content">
            <Clock size={20} className="provisional-icon" />
            <div>
              <strong>Provisional Edge Scorer Result</strong>
              <p>
                Calculated on-device using local ML models and clinical rules (v{meta.modelVersion || '2.0.0'}).
                {isSyncing ? ' Synchronizing with backend for authoritative SHAP factor explanations...' : ' Stored safely in offline queue. Authoritative server predictions will replace this upon synchronization.'}
              </p>
              {syncMessage && <small className="sync-note">{syncMessage}</small>}
            </div>
          </div>
          {typeof navigator !== 'undefined' && navigator.onLine && (
            <button
              type="button"
              onClick={handleManualSyncNow}
              disabled={isSyncing}
              className="btn-sync-inline"
            >
              <RefreshCw size={14} className={isSyncing ? 'spin-icon' : ''} />
              {isSyncing ? 'Syncing...' : 'Sync Server Result'}
            </button>
          )}
        </div>
      )}

      {/* Reported Prior Diagnosis Alert (Requirement 7) */}
      {hasReportedHistory && (
        <div className="clinical-history-alert animate-fade-in">
          <ShieldAlert size={22} className="alert-icon-warning" />
          <div className="alert-content">
            <strong>Patient-Reported Prior Clinical History:</strong>
            <p>
              The patient reported a prior medical history of{' '}
              {[
                reportedHistory.diabetes && 'Diabetes',
                reportedHistory.hypertension && 'Hypertension',
                reportedHistory.cvd && 'Cardiovascular Disease',
                reportedHistory.onBpMedication && 'Blood Pressure Medication'
              ].filter(Boolean).join(', ')}.
              This screening tool provides risk stratification, not diagnostic confirmation. Urgent referral to Primary Health Center (PHC) advised.
            </p>
          </div>
        </div>
      )}

      {/* Estimated Fields / Imputation Metadata (Requirement 7) */}
      {meta.estimatedFields && meta.estimatedFields.length > 0 && (
        <div className="estimated-fields-card animate-fade-in">
          <Info size={16} />
          <span>
            <strong>Clinical Estimation Notice:</strong>{' '}
            {meta.estimatedFields.map((f, i) => (
              <span key={i} className="estimated-pill">
                {typeof f === 'object' ? `${f.field}: ${f.reason}` : f}
              </span>
            ))}
          </span>
        </div>
      )}

      {/* Received Patient Screening Data Card */}
      {patientData && (
        <div className="patient-submitted-card animate-fade-in">
          <div className="patient-submitted-header">
            <FileCheck size={20} color="#10b981" />
            <h3 className="patient-submitted-title">Recorded Screening Physiological Measurements</h3>
          </div>
          <div className="patient-submitted-grid">
            <div><strong>Age / Gender:</strong> {patientData.age} Yrs ({patientData.gender})</div>
            <div><strong>Height / Weight:</strong> {patientData.height || '—'} cm / {patientData.weight || '—'} kg</div>
            <div><strong>Calculated BMI:</strong> {patientData.bmi || 'N/A'}</div>
            <div><strong>Blood Pressure:</strong> {patientData.systolic_bp ?? patientData.sys_bp ?? '—'}/{patientData.diastolic_bp ?? patientData.dia_bp ?? '—'} mmHg</div>
            <div><strong>Random Blood Glucose (RBS):</strong> {patientData.blood_glucose ?? patientData.glucose ?? '—'} mg/dL</div>
            <div><strong>Waist Size:</strong> {patientData.waist_circumference ?? patientData.waist ?? '—'} cm</div>
            <div><strong>Tobacco Use:</strong> {patientData.tobacco_usage_history || patientData.smoking_history || patientData.tobacco || 'never'}{patientData.tobacco_type ? ` (${patientData.tobacco_type === 'Other' && patientData.tobacco_other_type ? patientData.tobacco_other_type : patientData.tobacco_type})` : ''}</div>
            <div><strong>Alcohol Use:</strong> {patientData.alcohol_usage_history || patientData.alcohol_use || patientData.alcohol || 'never'}{patientData.alcohol_type ? ` (${patientData.alcohol_type === 'Other' && patientData.alcohol_other_type ? patientData.alcohol_other_type : patientData.alcohol_type})` : ''}</div>
            <div><strong>Physical Activity:</strong> {patientData.physical_activity ?? patientData.activity ?? 'moderate'}</div>
            {patientData.notes && (
              <div style={{ gridColumn: '1 / -1' }}>
                <strong>Clinical Notes:</strong> {patientData.notes}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Disease Risk Cards (Hypertension, Diabetes, CVD) */}
      <div className="result-cards-grid">
        {/* 1. Hypertension Card (Deterministic Rule-Based) */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <div>
                <span className="result-card-disease">{cards.hypertension?.diseaseName || "Hypertension Risk"}</span>
                <span className="result-method-tag">Deterministic Rule</span>
              </div>
              {getRiskBadge(cards.hypertension?.riskLevel)}
            </div>

            {/* Rule-based evaluation: No probability percentage or bar when probability is null */}
            <div className="result-score-box rule-based-box">
              <div className="result-score-header">
                <span>Evaluation Type</span>
                <strong>Clinical Rule</strong>
              </div>
              <p className="result-rule-criterion">
                Based on measured Blood Pressure criteria (Systolic ≥ 140 mmHg or Diastolic ≥ 90 mmHg).
              </p>
            </div>

            <div className="result-factors-title">Primary Clinical Indicators</div>
            <div className="result-factors-tags">
              {cards.hypertension?.factors && cards.hypertension.factors.length > 0 ? (
                cards.hypertension.factors.map((f, i) => (
                  <span key={i} className="factor-badge">{f}</span>
                ))
              ) : (
                <span className="factor-badge-neutral">BP within non-elevated parameters</span>
              )}
            </div>
          </div>

          <div className="result-recommendation" style={{ borderLeftColor: getBarColor(cards.hypertension?.riskLevel) }}>
            <strong>Action:</strong> {cards.hypertension?.recommendation}
          </div>
        </div>

        {/* 2. Diabetes Risk Card (ML Model) */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <div>
                <span className="result-card-disease">{cards.diabetes?.diseaseName || "Diabetes Risk"}</span>
                <span className="result-method-tag">ML Prediction</span>
              </div>
              {getRiskBadge(cards.diabetes?.riskLevel)}
            </div>

            {/* Model Probability Score */}
            <div className="result-score-box">
              <div className="result-score-header">
                <span>Probability Score</span>
                <strong>{cards.diabetes?.probabilityLabel || (cards.diabetes?.probability != null ? `${cards.diabetes.probability}%` : 'N/A')}</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${Math.min(100, Math.max(0, cards.diabetes?.probability || 0))}%`,
                    backgroundColor: getBarColor(cards.diabetes?.riskLevel)
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Top Contributing Factors</div>
            <div className="result-factors-tags">
              {cards.diabetes?.factors && cards.diabetes.factors.length > 0 ? (
                cards.diabetes.factors.map((f, i) => (
                  <span key={i} className="factor-badge">{f}</span>
                ))
              ) : (
                <span className="factors-pending-badge">
                  <Clock size={12} /> SHAP explanations compute on server sync
                </span>
              )}
            </div>
          </div>

          <div className="result-recommendation" style={{ borderLeftColor: getBarColor(cards.diabetes?.riskLevel) }}>
            <strong>Action:</strong> {cards.diabetes?.recommendation}
          </div>
        </div>

        {/* 3. Cardiovascular Disease (CVD) Risk Card (ML Model) */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <div>
                <span className="result-card-disease">{cards.cvd?.diseaseName || "Cardiovascular (CVD) Risk"}</span>
                <span className="result-method-tag">ML Prediction</span>
              </div>
              {getRiskBadge(cards.cvd?.riskLevel)}
            </div>

            {/* Model Probability Score */}
            <div className="result-score-box">
              <div className="result-score-header">
                <span>10-Year Risk Probability</span>
                <strong>{cards.cvd?.probabilityLabel || (cards.cvd?.probability != null ? `${cards.cvd.probability}%` : 'N/A')}</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${Math.min(100, Math.max(0, cards.cvd?.probability || 0))}%`,
                    backgroundColor: getBarColor(cards.cvd?.riskLevel)
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Top Contributing Factors</div>
            <div className="result-factors-tags">
              {cards.cvd?.factors && cards.cvd.factors.length > 0 ? (
                cards.cvd.factors.map((f, i) => (
                  <span key={i} className="factor-badge">{f}</span>
                ))
              ) : (
                <span className="factors-pending-badge">
                  <Clock size={12} /> SHAP explanations compute on server sync
                </span>
              )}
            </div>
          </div>

          <div className="result-recommendation" style={{ borderLeftColor: getBarColor(cards.cvd?.riskLevel) }}>
            <strong>Action:</strong> {cards.cvd?.recommendation}
          </div>
        </div>
      </div>

      {/* Clinical Attachments (Images, PDFs, Voice Recordings) */}
      {isRegisteredPatient && patientMeta.patientId ? (
        <PatientAttachments key={patientMeta.patientId} patientId={patientMeta.patientId} />
      ) : (
        <div className="card identity-unresolved-banner" style={{ margin: '20px 0', padding: '16px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#b45309' }}>
            <Info size={20} />
            <div>
              <strong>Identity Unresolved (Saved Locally)</strong>
              <div style={{ fontSize: '0.875rem', marginTop: '4px', color: '#92400e' }}>
                This screening was recorded offline or without backend patient identity resolution. Clinical attachments will be available once the patient identity is verified and synchronized with the server.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Action Buttons */}
      <div className="result-actions">
        <Link to="/screening" className="btn-action-primary">
          <RotateCcw size={18} /> Perform Another Screening
        </Link>
      </div>
    </div>
  );
};

export default ScreeningResult;
