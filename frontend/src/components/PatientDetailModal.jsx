import { useState, useEffect, useCallback } from 'react';
import {
  X,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Activity,
  Heart,
  Droplet,
  Info,
  RefreshCw,
  LogIn,
  ShieldAlert,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Paperclip
} from 'lucide-react';
import { getScreeningExplanation } from '../services/api';
import { getAuthToken } from '../services/auth';
import PatientAttachments from './PatientAttachments';
import './PatientDetailModal.css';

const PatientDetailModal = ({ patient, onClose }) => {
  const [activeTab, setActiveTab] = useState('hypertension');
  const hasScreening = Boolean(patient?.latest_screening_id);
  const [explanation, setExplanation] = useState(null);
  const [isLoading, setIsLoading] = useState(hasScreening);
  const [error, setError] = useState(null);
  const [errorStatus, setErrorStatus] = useState(null);

  const [prevScreeningId, setPrevScreeningId] = useState(patient?.latest_screening_id);
  if (patient?.latest_screening_id !== prevScreeningId) {
    setPrevScreeningId(patient?.latest_screening_id);
    setExplanation(null);
    setIsLoading(Boolean(patient?.latest_screening_id));
    setError(null);
    setErrorStatus(null);
  }

  const [retryTrigger, setRetryTrigger] = useState(0);

  const handleRetry = useCallback(() => {
    setIsLoading(true);
    setRetryTrigger(prev => prev + 1);
  }, []);

  useEffect(() => {
    let ignore = false;
    const screeningId = patient?.latest_screening_id;

    if (!screeningId) {
      return;
    }

    async function loadExplanation() {
      const token = getAuthToken();
      try {
        const data = await getScreeningExplanation(screeningId, 10, token);
        if (!ignore) {
          setExplanation(data);
          setError(null);
          setErrorStatus(null);
          setIsLoading(false);
        }
      } catch (err) {
        if (!ignore) {
          console.error('Failed to load screening explanation:', err);
          setError(err.message || 'Could not load clinical explanation.');
          setErrorStatus(err.status || null);
          setExplanation(null);
          setIsLoading(false);
        }
      }
    }

    loadExplanation();

    return () => {
      ignore = true;
    };
  }, [patient?.latest_screening_id, retryTrigger]);

  // Handle ESC key for accessibility
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!patient) return null;

  const formatDate = (dateString) => {
    if (!dateString) return 'Not available';
    try {
      const d = new Date(dateString);
      if (isNaN(d.getTime())) return 'Not available';
      return d.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return 'Not available';
    }
  };

  const renderRiskBadge = (level) => {
    if (level === 'High') {
      return (
        <span className="badge-risk badge-high">
          <AlertTriangle size={13} /> High Risk
        </span>
      );
    }
    if (level === 'Medium') {
      return (
        <span className="badge-risk badge-medium">
          <AlertCircle size={13} /> Medium Risk
        </span>
      );
    }
    if (level === 'Low') {
      return (
        <span className="badge-risk badge-low">
          <CheckCircle2 size={13} /> Low Risk
        </span>
      );
    }
    return (
      <span className="badge-risk badge-unassessed">
        <Activity size={13} /> Unassessed
      </span>
    );
  };

  // Reported history flags extraction
  const reportedHistory = explanation?.reported_history || {};
  const reportedConditions = [];
  if (reportedHistory.diabetes) reportedConditions.push('Diabetes');
  if (reportedHistory.hypertension) reportedConditions.push('Hypertension');
  if (reportedHistory.heart_disease || reportedHistory.cvd) reportedConditions.push('Cardiovascular / Heart Disease');
  if (reportedHistory.on_bp_medication) reportedConditions.push('Blood Pressure Medication');

  // Estimated fields metadata
  const estimatedFields = explanation?.estimated_fields || [];

  // SHAP Scale and Bar rendering
  const renderShapVisualizer = (diseaseExplanation) => {
    if (!diseaseExplanation) return null;

    if (diseaseExplanation.status === 'unavailable') {
      return (
        <div className="dash-empty-state" style={{ margin: 0, padding: '24px' }}>
          <div className="dash-empty-icon" style={{ backgroundColor: '#fef2f2', color: '#dc2626' }}>
            <AlertCircle size={24} />
          </div>
          <div className="dash-empty-title">Explanation Unavailable</div>
          <div className="dash-empty-desc">
            {diseaseExplanation.unavailable_reason || 'Model feature contributions are not available for this record.'}
          </div>
        </div>
      );
    }

    const contributions = diseaseExplanation.contributions || [];

    if (contributions.length === 0) {
      return (
        <div className="dash-empty-state" style={{ margin: 0, padding: '24px' }}>
          <div className="dash-empty-title">No Feature Contributions Returned</div>
          <div className="dash-empty-desc">The model did not return any factor weights for this screening.</div>
        </div>
      );
    }

    // Shared visual scale across all returned contributions: max absolute SHAP magnitude
    const maxAbs = Math.max(...contributions.map(c => Math.abs(c.shap_value || 0)), 0.001);

    return (
      <div className="shap-visualizer-container">
        <div className="shap-legend">
          <div className="shap-legend-item">
            <span style={{ width: 12, height: 12, backgroundColor: '#ef4444', borderRadius: 2 }}></span>
            <span>Positive SHAP (&gt; 0): Pushes Risk Upward</span>
          </div>
          <div className="shap-legend-item">
            <span style={{ width: 12, height: 12, backgroundColor: '#10b981', borderRadius: 2 }}></span>
            <span>Negative SHAP (&lt; 0): Pushes Risk Downward</span>
          </div>
          <div style={{ marginLeft: 'auto', fontStyle: 'italic', fontSize: '0.75rem' }}>
            Log-odds contribution scale (symmetric [-{maxAbs.toFixed(2)}, +{maxAbs.toFixed(2)}])
          </div>
        </div>

        <div role="region" aria-label="Feature Contributions Chart" style={{ border: '1px solid var(--color-border)', borderRadius: '8px', overflow: 'hidden' }}>
          {contributions.map((c) => {
            const shapVal = Number(c.shap_value) || 0;
            const isPositive = shapVal > 0;
            const isNegative = shapVal < 0;
            // Width as percentage of half-scale (50% max)
            const widthPct = Math.min(50, (Math.abs(shapVal) / maxAbs) * 50);

            return (
              <div key={c.feature} className="shap-bar-row">
                <div className="shap-feature-info">
                  <span className="shap-feature-label">{c.label || c.feature}</span>
                  {c.observed_value !== null && c.observed_value !== undefined && (
                    <span className="shap-feature-observed">Observed: {String(c.observed_value)}</span>
                  )}
                </div>

                {/* Symmetric Diverging Bar */}
                <div className="shap-diverging-track" aria-hidden="true">
                  <div className="shap-center-line"></div>
                  {isPositive && (
                    <div
                      className="shap-bar-fill positive"
                      style={{ width: `${widthPct}%` }}
                      title={`Pushes risk upward by +${shapVal.toFixed(4)}`}
                    ></div>
                  )}
                  {isNegative && (
                    <div
                      className="shap-bar-fill negative"
                      style={{ width: `${widthPct}%` }}
                      title={`Pushes risk downward by ${shapVal.toFixed(4)}`}
                    ></div>
                  )}
                </div>

                <div className={`shap-val-text ${isPositive ? 'positive' : isNegative ? 'negative' : ''}`}>
                  {isPositive ? `+${shapVal.toFixed(4)}` : shapVal.toFixed(4)}
                </div>

                <div>
                  {isPositive && (
                    <span className="shap-direction-badge badge-inc-risk">
                      <ArrowUpRight size={13} /> Increases Risk
                    </span>
                  )}
                  {isNegative && (
                    <span className="shap-direction-badge badge-dec-risk">
                      <ArrowDownRight size={13} /> Decreases Risk
                    </span>
                  )}
                  {!isPositive && !isNegative && (
                    <span className="shap-direction-badge badge-neutral">
                      <Minus size={13} /> Neutral
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Plain language summary */}
        {diseaseExplanation.summary_factors && diseaseExplanation.summary_factors.length > 0 && (
          <div style={{ marginTop: '12px', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
            <strong>Top Contributing Clinical Factors:</strong>
            <ul style={{ margin: '6px 0 0 0', paddingLeft: '20px' }}>
              {diseaseExplanation.summary_factors.map((f, idx) => (
                <li key={idx}>{f}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  // Hypertension Rule-Based Details
  const renderHypertensionExplanation = (hypExplanation) => {
    if (!hypExplanation) return null;

    if (hypExplanation.status === 'unavailable' && hypExplanation.method !== 'deterministic_rule') {
      return (
        <div className="dash-empty-state" style={{ margin: 0, padding: '24px' }}>
          <div className="dash-empty-icon" style={{ backgroundColor: '#fef2f2', color: '#dc2626' }}>
            <AlertCircle size={24} />
          </div>
          <div className="dash-empty-title">Hypertension Explanation Unavailable</div>
          <div className="dash-empty-desc">
            {hypExplanation.unavailable_reason || 'Blood pressure readings are unavailable on this screening.'}
          </div>
        </div>
      );
    }

    const rule = hypExplanation.rule_details;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="rule-grid">
          <div className={`rule-metric-box ${rule?.systolic_threshold_met ? 'threshold-met' : ''}`}>
            <span className="rule-metric-title">Systolic Blood Pressure</span>
            <span className="rule-metric-val">{rule?.systolic_bp !== null ? `${rule?.systolic_bp} mmHg` : 'N/A'}</span>
            <span className={`rule-threshold-status ${rule?.systolic_threshold_met ? 'status-danger' : 'status-safe'}`}>
              Threshold: &ge; 140 mmHg &bull; {rule?.systolic_threshold_met ? 'THRESHOLD MET (High)' : 'Within normal limits'}
            </span>
          </div>

          <div className={`rule-metric-box ${rule?.diastolic_threshold_met ? 'threshold-met' : ''}`}>
            <span className="rule-metric-title">Diastolic Blood Pressure</span>
            <span className="rule-metric-val">{rule?.diastolic_bp !== null ? `${rule?.diastolic_bp} mmHg` : 'N/A'}</span>
            <span className={`rule-threshold-status ${rule?.diastolic_threshold_met ? 'status-danger' : 'status-safe'}`}>
              Threshold: &ge; 90 mmHg &bull; {rule?.diastolic_threshold_met ? 'THRESHOLD MET (High)' : 'Within normal limits'}
            </span>
          </div>
        </div>

        <div style={{ backgroundColor: 'var(--color-background)', padding: '14px 18px', borderRadius: '8px', border: '1px solid var(--color-border)', fontSize: '0.875rem' }}>
          <p style={{ margin: '0 0 8px 0', fontWeight: 700, color: 'var(--color-text)' }}>
            Clinical Rule Assessment: {rule?.threshold_met ? 'High Clinical Risk Flagged' : 'Normal / Low Risk'}
          </p>
          <p style={{ margin: 0, color: 'var(--color-text-secondary)', fontSize: '0.825rem' }}>
            {hypExplanation.message}
          </p>
        </div>

        {hypExplanation.summary_factors && hypExplanation.summary_factors.length > 0 && (
          <div style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
            <strong>Rule Findings:</strong>
            <ul style={{ margin: '6px 0 0 0', paddingLeft: '20px' }}>
              {hypExplanation.summary_factors.map((f, idx) => (
                <li key={idx}>{f}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-patient-name"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="modal-header">
          <div className="modal-title-area">
            <h2 id="modal-patient-name">
              <span>{patient.name || 'Unnamed Patient'}</span>
              {renderRiskBadge(patient.overall_risk_level)}
            </h2>
            <div className="modal-patient-meta">
              <span>Patient ID: <strong>{patient.patient_id}</strong></span>
              <span>&bull;</span>
              <span>Demographics: <strong>{patient.age ? `${patient.age} yrs` : 'Age N/A'}{patient.gender ? `, ${patient.gender}` : ''}</strong></span>
              <span>&bull;</span>
              <span>Latest Screening: <strong>{formatDate(patient.latest_screening_date)}</strong> {patient.latest_screening_id ? `(${patient.latest_screening_id})` : ''}</span>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close patient details"
          >
            <X size={20} />
          </button>
        </header>

        {/* Body */}
        <div className="modal-body">
          {/* No completed screening state */}
          {!patient.latest_screening_id && (
            <>
              <div className="dash-empty-state" style={{ margin: '0 0 16px 0' }}>
                <div className="dash-empty-icon">
                  <Info size={24} />
                </div>
                <div className="dash-empty-title">No Completed Screening Available</div>
                <div className="dash-empty-desc">
                  This patient is registered in the clinic database but has not yet undergone a completed clinical screening.
                  Clinical risk explanations and SHAP feature contributions are generated once a screening is recorded.
                </div>
              </div>
              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '16px' }}>
                <div className="disease-header-row" style={{ marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Paperclip size={18} style={{ color: 'var(--color-primary)' }} />
                    <strong style={{ fontSize: '1.05rem', color: 'var(--color-text)' }}>Patient Documents &amp; Recordings</strong>
                  </div>
                  <span className="disease-method-tag">Patient ID: {patient.patient_id}</span>
                </div>
                <PatientAttachments patientId={patient.patient_id} readOnly={false} />
              </div>
            </>
          )}

          {/* Error Banner */}
          {error && (
            <div className="dash-error-state" role="alert" style={{ margin: 0 }}>
              <div className="dash-error-header">
                <AlertTriangle size={18} />
                <span>Explanation Service Error {errorStatus ? `(HTTP ${errorStatus})` : ''}</span>
              </div>
              <div className="dash-error-msg">
                {errorStatus === 401 ? (
                  <span>Your supervisor session has expired. Please log in again to view screening explanations.</span>
                ) : errorStatus === 403 ? (
                  <span>Access restricted: Only verified supervisors and medical doctors are authorized to view SHAP risk explanations.</span>
                ) : (
                  <span>{error}</span>
                )}
              </div>
              <div className="dash-error-actions">
                {errorStatus === 401 ? (
                  <a href="/login" className="dash-retry-btn" style={{ textDecoration: 'none' }}>
                    <LogIn size={14} /> Log In Again
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="dash-retry-btn"
                  >
                    <RefreshCw size={14} /> Retry
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Loading Indicator */}
          {isLoading && (
            <div className="dash-loading-state" role="status" style={{ margin: 0 }}>
              <RefreshCw size={20} className="spinner" />
              <span>Computing model SHAP risk contributions...</span>
            </div>
          )}

          {/* Content when explanation loaded */}
          {patient.latest_screening_id && explanation && !isLoading && (
            <>
              {/* Reported History Banner */}
              {reportedConditions.length > 0 && (
                <div className="history-banner modal-history-banner" role="status">
                  <ShieldAlert size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Reported Medical History:</strong> Patient self-reported previous diagnosis of{' '}
                    <strong>{reportedConditions.join(', ')}</strong> during intake.
                  </div>
                </div>
              )}

              {/* Estimated Fields Badges */}
              {estimatedFields.length > 0 && (
                <div className="estimated-fields-box">
                  <span style={{ fontWeight: 700, color: 'var(--color-text-secondary)' }}>Imputed Intake Fields:</span>
                  {estimatedFields.map((ef, i) => (
                    <span key={i} className="estimated-badge" title={ef.reason || 'Estimated field'}>
                      <Info size={12} /> {ef.field}: {String(ef.value)}
                    </span>
                  ))}
                </div>
              )}

              {/* Disease Tabs */}
              <nav className="disease-tabs-nav" aria-label="Disease Explanation Tabs">
                <button
                  type="button"
                  className={`disease-tab-btn ${activeTab === 'hypertension' ? 'active' : ''}`}
                  onClick={() => setActiveTab('hypertension')}
                >
                  <Activity size={16} />
                  <span>Hypertension</span>
                  {explanation.hypertension?.risk_level && (
                    <span style={{ fontSize: '0.75rem', opacity: 0.85 }}>({explanation.hypertension.risk_level})</span>
                  )}
                </button>

                <button
                  type="button"
                  className={`disease-tab-btn ${activeTab === 'diabetes' ? 'active' : ''}`}
                  onClick={() => setActiveTab('diabetes')}
                >
                  <Droplet size={16} />
                  <span>Diabetes</span>
                  {explanation.diabetes?.risk_level && (
                    <span style={{ fontSize: '0.75rem', opacity: 0.85 }}>({explanation.diabetes.risk_level})</span>
                  )}
                </button>

                <button
                  type="button"
                  className={`disease-tab-btn ${activeTab === 'cardiovascular' ? 'active' : ''}`}
                  onClick={() => setActiveTab('cardiovascular')}
                >
                  <Heart size={16} />
                  <span>Cardiovascular</span>
                  {explanation.cardiovascular?.risk_level && (
                    <span style={{ fontSize: '0.75rem', opacity: 0.85 }}>({explanation.cardiovascular.risk_level})</span>
                  )}
                </button>

                <button
                  type="button"
                  className={`disease-tab-btn ${activeTab === 'attachments' ? 'active' : ''}`}
                  onClick={() => setActiveTab('attachments')}
                >
                  <Paperclip size={16} />
                  <span>Attachments</span>
                </button>
              </nav>

              {/* Tab Panels */}
              <div className="disease-section-card">
                {activeTab === 'hypertension' && (
                  <>
                    <div className="disease-header-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <strong style={{ fontSize: '1.05rem', color: 'var(--color-text)' }}>Hypertension Screening Breakdown</strong>
                        {renderRiskBadge(explanation.hypertension?.risk_level)}
                      </div>
                      <span className="disease-method-tag">Method: Clinical BP Threshold Rule (&ge; 140 / &ge; 90 mmHg)</span>
                    </div>
                    {renderHypertensionExplanation(explanation.hypertension)}
                  </>
                )}

                {activeTab === 'diabetes' && (
                  <>
                    <div className="disease-header-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <strong style={{ fontSize: '1.05rem', color: 'var(--color-text)' }}>Diabetes Tree SHAP Explanations</strong>
                        {renderRiskBadge(explanation.diabetes?.risk_level)}
                        {explanation.diabetes?.probability !== null && explanation.diabetes?.probability !== undefined && (
                          <span style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                            Model Probability: <strong>{Number(explanation.diabetes.probability).toFixed(1)}%</strong>
                          </span>
                        )}
                      </div>
                      <span className="disease-method-tag">Method: XGBoost + Tree SHAP (log-odds space)</span>
                    </div>
                    {renderShapVisualizer(explanation.diabetes)}
                  </>
                )}

                {activeTab === 'cardiovascular' && (
                  <>
                    <div className="disease-header-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <strong style={{ fontSize: '1.05rem', color: 'var(--color-text)' }}>Cardiovascular Linear SHAP Explanations</strong>
                        {renderRiskBadge(explanation.cardiovascular?.risk_level)}
                        {explanation.cardiovascular?.probability !== null && explanation.cardiovascular?.probability !== undefined && (
                          <span style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
                            Model Probability: <strong>{Number(explanation.cardiovascular.probability).toFixed(1)}%</strong>
                          </span>
                        )}
                      </div>
                      <span className="disease-method-tag">Method: Calibrated Linear Model + SHAP</span>
                    </div>
                    {renderShapVisualizer(explanation.cardiovascular)}
                  </>
                )}

                {activeTab === 'attachments' && (
                  <div>
                    <div className="disease-header-row" style={{ marginBottom: 14 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <strong style={{ fontSize: '1.05rem', color: 'var(--color-text)' }}>Patient Documents &amp; Recordings</strong>
                      </div>
                      <span className="disease-method-tag">Patient ID: {patient.patient_id}</span>
                    </div>
                    <PatientAttachments patientId={patient.patient_id} readOnly={false} />
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer with Mandatory Clinical Disclaimer */}
        <footer className="modal-footer">
          <p className="clinical-disclaimer-text">
            &ldquo;This is a risk-screening aid, not a diagnosis. Results must be confirmed by a doctor with clinical testing.&rdquo;
          </p>
          <button
            type="button"
            className="dash-page-btn"
            onClick={onClose}
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};

export default PatientDetailModal;

