import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  User, 
  Stethoscope, 
  Plus, 
  Users, 
  AlertTriangle, 
  Clock, 
  Wifi, 
  WifiOff, 
  RefreshCw, 
  ArrowRight, 
  History, 
  CheckCircle2, 
  ShieldCheck, 
  ChevronRight, 
  ChevronDown, 
  ChevronUp, 
  Info, 
  LayoutDashboard, 
  Mic, 
  Paperclip, 
  X 
} from 'lucide-react';
import { getCurrentUser, getAuthToken } from '../services/auth';
import { useSyncQueue } from '../hooks/useSyncQueue.js';
import { getAshaOverview } from '../services/api.js';
import { getBlockedIdentityScreenings, attachIdentityReferenceToScreening } from '../services/storage.js';
import { notifySyncQueueUpdated } from '../services/syncService.js';
import { formatAadhaarNumber, cleanAadhaarNumber, verifyMockAadhaar, deriveOpaqueIdentityReference } from '../services/aadhaar.js';
import PatientAttachments from '../components/PatientAttachments';
import './Home.css';

const Home = () => {
  const user = getCurrentUser();

  const {
    isOnline,
    isSyncing,
    unsyncedCount,
    actionableCount,
    queueStats,
    triggerSync
  } = useSyncQueue();

  const [overview, setOverview] = useState(null);
  const [isLoadingOverview, setIsLoadingOverview] = useState(true);
  const [syncMessage, setSyncMessage] = useState('');
  const [selectedAttachmentPatient, setSelectedAttachmentPatient] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [isAttentionExpanded, setIsAttentionExpanded] = useState(false);
  const [blockedRecords, setBlockedRecords] = useState([]);
  const [recoveryInputs, setRecoveryInputs] = useState({});

  // Load blocked identity_unresolved records requiring Aadhaar re-entry
  useEffect(() => {
    let ignore = false;
    const loadBlocked = async () => {
      try {
        const list = await getBlockedIdentityScreenings();
        if (!ignore) {
          setBlockedRecords(list);
          setRecoveryInputs((prev) => {
            const next = { ...prev };
            for (const rec of list) {
              if (!next[rec.id]) {
                next[rec.id] = {
                  aadhaar: '',
                  patientName: rec.patientName && rec.patientName !== 'Patient' ? rec.patientName : '',
                  age: rec.age !== '' && rec.age !== null && rec.age !== undefined ? String(rec.age) : '',
                  gender: rec.gender || '',
                  error: '',
                  isSubmitting: false
                };
              }
            }
            return next;
          });
        }
      } catch (err) {
        console.warn('[Home] Could not load blocked queue records:', err);
      }
    };
    loadBlocked();
    return () => {
      ignore = true;
    };
  }, [queueStats.blockedIdentity, unsyncedCount, refreshTrigger]);

  const handleRecoveryFieldChange = (recordId, field, value) => {
    const formattedValue = field === 'aadhaar' ? formatAadhaarNumber(value) : value;
    setRecoveryInputs((prev) => ({
      ...prev,
      [recordId]: {
        ...(prev[recordId] || {}),
        [field]: formattedValue,
        error: ''
      }
    }));
  };

  const handleRecoverBlockedRecord = async (record) => {
    const input = recoveryInputs[record.id] || {};
    const clean = cleanAadhaarNumber(input.aadhaar || '');
    if (clean.length !== 12) {
      setRecoveryInputs((prev) => ({
        ...prev,
        [record.id]: { ...input, error: 'Please enter a valid 12-digit Aadhaar number.' }
      }));
      return;
    }

    setRecoveryInputs((prev) => ({
      ...prev,
      [record.id]: { ...input, error: '', isSubmitting: true }
    }));

    try {
      const verifyRes = await verifyMockAadhaar(clean);
      if (!verifyRes.success) {
        setRecoveryInputs((prev) => ({
          ...prev,
          [record.id]: { ...input, isSubmitting: false, error: verifyRes.message || 'Invalid Aadhaar input.' }
        }));
        return;
      }

      const isDemo = Boolean(verifyRes.data?.isRegisteredDemo && verifyRes.data?.mockRegistryRef);
      const identityRef = isDemo
        ? verifyRes.data.mockRegistryRef
        : await deriveOpaqueIdentityReference(clean);

      if (!identityRef) {
        setRecoveryInputs((prev) => ({
          ...prev,
          [record.id]: { ...input, isSubmitting: false, error: 'Could not derive a valid identity reference.' }
        }));
        return;
      }

      const resolvedName = isDemo
        ? verifyRes.data.patientName
        : ((input.patientName || '').trim() || record.patientName || 'Patient');
      const resolvedAge = isDemo
        ? verifyRes.data.age
        : (input.age !== '' ? input.age : record.age);
      const resolvedGender = isDemo
        ? verifyRes.data.gender
        : (input.gender || record.gender || 'female');

      await attachIdentityReferenceToScreening(record.id, {
        identity_reference: identityRef,
        patientName: resolvedName,
        age: resolvedAge,
        gender: resolvedGender
      });
      notifySyncQueueUpdated({ type: 'queue_updated' });

      if (isOnline) {
        const syncRes = await triggerSync(true);
        setRefreshTrigger((prev) => prev + 1);
        if (syncRes?.syncedCount > 0) {
          setSyncMessage(`Recovered identity and synchronized ${syncRes.syncedCount} screening record(s) to the backend.`);
        } else if (syncRes?.status === 'unauthenticated') {
          setSyncMessage('Identity linked locally. Please sign in again as ASHA worker to upload.');
        } else {
          setSyncMessage('Identity linked to existing screening. Synchronization will complete automatically.');
        }
      } else {
        setRefreshTrigger((prev) => prev + 1);
        setSyncMessage('Identity linked to existing screening. It will synchronize automatically when connectivity returns.');
      }
    } catch (err) {
      setRecoveryInputs((prev) => ({
        ...prev,
        [record.id]: { ...input, isSubmitting: false, error: err.message || 'Recovery failed. Record remains safely saved.' }
      }));
    }
  };

  // Close attachments modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && selectedAttachmentPatient) {
        setSelectedAttachmentPatient(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedAttachmentPatient]);

  // Load genuine clinic overview from authoritative backend
  useEffect(() => {
    let ignore = false;
    const token = getAuthToken();

    const fetchOverview = async () => {
      if (!isOnline || !token) {
        setIsLoadingOverview(false);
        return;
      }
      setIsLoadingOverview(true);
      try {
        const data = await getAshaOverview(token);
        if (!ignore) {
          setOverview(data);
        }
      } catch (err) {
        if (!ignore) {
          console.warn('[Home] Could not load ASHA overview:', err);
        }
      } finally {
        if (!ignore) {
          setIsLoadingOverview(false);
        }
      }
    };

    fetchOverview();
    return () => {
      ignore = true;
    };
  }, [isOnline, refreshTrigger]);

  // Genuine metrics directly from SQLite database
  const screenedTodayCount = overview?.screened_today || 0;
  const highRiskCount = overview?.high_risk_count || 0;
  const followupsDueCount = overview?.followups_due ?? highRiskCount;
  const attentionList = overview?.attention_required || [];
  const visibleAttentionList = isAttentionExpanded ? attentionList : attentionList.slice(0, 5);
  const recentPatients = overview?.recent_patients || [];

  const handleSyncClick = async () => {
    if (!isOnline) {
      setSyncMessage('Device is currently offline. Synchronization will resume automatically when network connectivity is restored.');
      return;
    }
    if (unsyncedCount === 0) {
      setSyncMessage('All local screening records are already synchronized.');
      return;
    }
    setSyncMessage('');
    
    try {
      const result = await triggerSync(true);
      setRefreshTrigger(prev => prev + 1);
      if (result.status === 'offline') {
        setSyncMessage('Device is currently offline. Synchronization will resume automatically when connectivity is restored.');
      } else if (result.status === 'unauthenticated') {
        setSyncMessage('Authentication required: please log in as an authorized ASHA worker to upload screening records.');
      } else if (result.syncedCount > 0 && result.failedCount === 0) {
        setSyncMessage(`Successfully synchronized ${result.syncedCount} screening record(s) to server.`);
      } else if (result.syncedCount > 0 && result.failedCount > 0) {
        setSyncMessage(`Synchronized ${result.syncedCount} record(s). ${result.failedCount} record(s) encountered errors and remain securely saved locally with retry backoff.`);
      } else if (result.failedCount > 0) {
        setSyncMessage(`Sync attempt completed: ${result.failedCount} record(s) could not be uploaded. Records remain safely stored with retry backoff.`);
      } else if (actionableCount === 0 && queueStats.blockedIdentity > 0) {
        setSyncMessage(`${queueStats.blockedIdentity} local record(s) have no registered patient identity reference and cannot upload automatically. They remain safely saved locally.`);
      } else if (actionableCount === 0 && queueStats.authError > 0) {
        setSyncMessage(`${queueStats.authError} record(s) require you to sign in again before uploading.`);
      } else {
        setSyncMessage('All queued records are up to date.');
      }
    } catch {
      setSyncMessage('Sync process encountered an error. Records remain safely stored in offline queue.');
    }
  };

  const renderRiskBadge = (level) => {
    const l = (level || '').toLowerCase();
    if (l === 'high') return <span className="badge-risk badge-high">High Risk</span>;
    if (l === 'medium') return <span className="badge-risk badge-medium">Medium Risk</span>;
    if (l === 'low') return <span className="badge-risk badge-low">Low Risk</span>;
    return <span className="badge-risk badge-low" style={{ background: '#f1f5f9', color: '#64748b' }}>Unassessed</span>;
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    try {
      return new Date(dateStr).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return dateStr;
    }
  };


  const renderSupervisorHome = () => {
    return (
      <div className="asha-dashboard-container animate-fade-in">
        <section className="asha-welcome-header">
          <div className="welcome-text-group">
            <div className="asha-identity-pill">
              <ShieldCheck size={16} className="pill-icon" />
              <span>Supervisor Controls</span>
            </div>
            <h1 className="welcome-title">
              Welcome back, <span>{user?.name || 'Supervisor'}</span>
            </h1>
            <p className="welcome-sub">
              Supervisor ID: <strong>{user?.userId || 'SUP001'}</strong> &nbsp;•&nbsp; Role: <strong>Supervisor</strong>
            </p>
          </div>

          <div className="primary-action-wrap">
            <Link to="/dashboard" className="btn-primary-screening btn-supervisor-dashboard">
              <div className="btn-icon-circle">
                <LayoutDashboard size={24} strokeWidth={3} />
              </div>
              <div className="btn-text-content">
                <span className="btn-main-label">ACCESS DASHBOARD</span>
                <span className="btn-sub-label">View community screening activity</span>
              </div>
              <ArrowRight size={20} className="btn-arrow" />
            </Link>
          </div>
        </section>

        <div className="dashboard-two-col">
          <section className="dashboard-card sync-card">
            <div className="card-header">
              <div className="card-title-group">
                <Users size={20} className="header-icon text-blue" />
                <h2 className="card-title">Team Overview</h2>
              </div>
            </div>
            <div className="sync-body">
              <p style={{color: 'var(--color-text-secondary)', fontSize: '0.9rem'}}>
                Monitor community screening activity, high-risk cases, and pending follow-ups from your ASHA team.
              </p>
              <Link to="/dashboard" className="btn-sync-now" style={{width: 'fit-content'}}>
                Go to Supervisor Dashboard <ArrowRight size={16} />
              </Link>
            </div>
          </section>
        </div>
      </div>
    );
  };

  if (user?.role === 'SUPERVISOR') {
    return renderSupervisorHome();
  }

  return (
    <div className="asha-dashboard-container animate-fade-in">
      
      {/* Section A: Welcome & ASHA Worker Identity */}
      <section className="asha-welcome-header">
        <div className="welcome-text-group">
          <div className="asha-identity-pill">
            <ShieldCheck size={16} className="pill-icon" />
            <span>Community Health Field Operations</span>
          </div>
          <h1 className="welcome-title">
            Welcome back, <span>{user?.name || 'ASHA Worker'}</span>
          </h1>
          <p className="welcome-sub">
            ASHA ID: <strong>{user?.userId || 'ASHA001'}</strong> &nbsp;•&nbsp; Role: <strong>{user?.role || 'ASHA'} Worker</strong>
          </p>
        </div>

        {/* Section B: Primary Actions - New Screening & Voice Screening */}
        <div className="primary-action-wrap">
          <Link to="/screening" className="btn-primary-screening">
            <div className="btn-icon-circle">
              <Plus size={24} strokeWidth={3} />
            </div>
            <div className="btn-text-content">
              <span className="btn-main-label">+ NEW PATIENT SCREENING</span>
              <span className="btn-sub-label">Start a new community screening</span>
            </div>
            <ArrowRight size={20} className="btn-arrow" />
          </Link>

          <Link to="/voice-screening" className="btn-primary-screening btn-voice-home" style={{ marginTop: '0.5rem', background: 'linear-gradient(135deg, #7e22ce, #6b21a8)' }}>
            <div className="btn-icon-circle" style={{ backgroundColor: 'rgba(255, 255, 255, 0.25)' }}>
              <Mic size={24} strokeWidth={2.5} />
            </div>
            <div className="btn-text-content">
              <span className="btn-main-label">VOICE-ASSISTED SCREENING</span>
              <span className="btn-sub-label">Speak consultation in EN, HI, or GU</span>
            </div>
            <ArrowRight size={20} className="btn-arrow" />
          </Link>
        </div>
      </section>

      {/* Section C: Today's Operational Activity */}
      <section className="activity-stats-section">
        <h2 className="section-title-sm">
          <Clock size={18} /> Today's Activity Summary
        </h2>

        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-icon-wrap blue">
              <Stethoscope size={22} />
            </div>
            <div className="stat-data">
              <div className="stat-number">{screenedTodayCount}</div>
              <div className="stat-label">Screened Today</div>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-icon-wrap red">
              <AlertTriangle size={22} />
            </div>
            <div className="stat-data">
              <div className="stat-number">{highRiskCount}</div>
              <div className="stat-label">High-Risk Cases</div>
            </div>
          </div>

          <div 
            className="stat-card"
            style={{ cursor: 'pointer' }}
            title="Click to view all high-risk patients requiring follow-up"
            onClick={() => {
              document.querySelector('.attention-card')?.scrollIntoView({ behavior: 'smooth' });
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                document.querySelector('.attention-card')?.scrollIntoView({ behavior: 'smooth' });
              }
            }}
          >
            <div className="stat-icon-wrap amber">
              <Users size={22} />
            </div>
            <div className="stat-data">
              <div className="stat-number">{followupsDueCount}</div>
              <div className="stat-label">Follow-ups Due</div>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-icon-wrap teal">
              <RefreshCw size={22} className={isSyncing ? 'spinner' : ''} />
            </div>
            <div className="stat-data">
              <div className="stat-number">{unsyncedCount}</div>
              <div className="stat-label">Pending Sync</div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Grid: Attention & Sync */}
      <div className="dashboard-two-col">
        
        {/* Section D: Follow-up / Attention Required */}
        <section className="dashboard-card attention-card">
          <div className="card-header">
            <div className="card-title-group">
              <AlertTriangle size={20} className="header-icon text-amber" />
              <h2 className="card-title">Attention Required</h2>
            </div>
            <span className="badge-count-sm">{attentionList.length} Patients</span>
          </div>

          {isLoadingOverview ? (
            <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
              <RefreshCw size={20} className="spinner text-blue" style={{ margin: '0 auto 8px' }} />
              <p style={{ margin: 0, fontSize: '0.9rem' }}>Loading patient overview...</p>
            </div>
          ) : attentionList.length > 0 ? (
            <div className="attention-list">
              {visibleAttentionList.map((item) => (
                <div key={item.patient_id} className="attention-item animate-fade-in">
                  <div className="item-info">
                    <div className="item-header-row">
                      <strong className="item-name">{item.name || 'Unnamed Patient'}</strong>
                      <span className="item-pid">{item.patient_id}</span>
                    </div>
                    <div className="item-meta">
                      {item.gender ? item.gender.charAt(0).toUpperCase() + item.gender.slice(1) : 'N/A'} • {item.age ? `${item.age} yrs` : 'Age N/A'} • Last: {formatDate(item.latest_screening_date)}
                    </div>
                    <div className="item-status-note">
                      <span className="status-dot red"></span>
                      <span>{item.status_note || 'High Risk Follow-up Required'}</span>
                    </div>
                  </div>

                  <div className="item-action">
                    {renderRiskBadge(item.highest_risk)}
                    <Link to="/screening" className="btn-item-view">
                      Action <ChevronRight size={14} />
                    </Link>
                  </div>
                </div>
              ))}

              {attentionList.length > 5 && (
                <button
                  type="button"
                  className="btn-toggle-attention"
                  onClick={() => setIsAttentionExpanded(prev => !prev)}
                  aria-expanded={isAttentionExpanded}
                >
                  <span>
                    {isAttentionExpanded 
                      ? 'Show less' 
                      : `View all ${attentionList.length} patients`}
                  </span>
                  {isAttentionExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              )}
            </div>
          ) : (
            <div className="empty-state-card" style={{ padding: '24px', textAlign: 'center' }}>
              <CheckCircle2 size={32} className="text-green" style={{ margin: '0 auto 8px' }} />
              <h3 style={{ fontSize: '1rem', margin: '0 0 4px' }}>No high-risk patients requiring immediate follow-up</h3>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.85rem', margin: 0 }}>
                All screened patients are currently stable or unassessed.
              </p>
            </div>
          )}
        </section>

        {/* Section F: Offline / Sync Status */}
        <section className="dashboard-card sync-card">
          <div className="card-header">
            <div className="card-title-group">
              {isOnline ? (
                <Wifi size={20} className="header-icon text-green" />
              ) : (
                <WifiOff size={20} className="header-icon text-amber" />
              )}
              <h2 className="card-title">PWA Sync Status</h2>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <span className={`sync-pill ${isOnline ? 'online' : 'offline'}`} title="Browser Connectivity Status">
                {isOnline ? 'Online' : 'Offline'}
              </span>
              <span className={`sync-pill ${isSyncing ? 'syncing' : actionableCount > 0 ? 'pending' : unsyncedCount > 0 ? 'pending' : 'synced'}`}>
                {isSyncing ? 'Syncing...' : actionableCount > 0 ? `${actionableCount} Pending` : unsyncedCount > 0 ? `${unsyncedCount} Needs Action` : 'All Synced'}
              </span>
            </div>
          </div>

          <div className="sync-body">
            {unsyncedCount > 0 ? (
              <div className="sync-status-box warning">
                <div className="sync-status-text">
                  <strong>{unsyncedCount} screening record{unsyncedCount > 1 ? 's' : ''}</strong> stored in local offline queue:
                  {(queueStats.pending + (queueStats.resolvableIdentity || 0)) > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                      • {queueStats.pending + (queueStats.resolvableIdentity || 0)} waiting to synchronize automatically
                    </div>
                  )}
                  {queueStats.failed > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                      • {queueStats.failed} failed (retrying automatically with exponential backoff)
                    </div>
                  )}
                  {(queueStats.blockedIdentity || 0) > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-danger)' }}>
                      • {queueStats.blockedIdentity} require patient registration / identity resolution (unregistered Aadhaar cannot auto-upload)
                    </div>
                  )}
                  {queueStats.validationError > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-danger)' }}>
                      • {queueStats.validationError} failed validation and require correction
                      {queueStats.validationErrors?.length > 0 ? `: ${queueStats.validationErrors[0]}` : ''}
                    </div>
                  )}
                  {queueStats.authError > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-danger)' }}>
                      • {queueStats.authError} require ASHA re-login to resume upload
                    </div>
                  )}
                </div>
                <button 
                  type="button" 
                  onClick={handleSyncClick} 
                  disabled={!isOnline || isSyncing}
                  className="btn-sync-now"
                  title={!isOnline ? "Sync disabled while offline" : isSyncing ? "Sync in progress..." : "Upload pending records"}
                >
                  <RefreshCw size={16} className={isSyncing ? 'spinner' : ''} />
                  <span>{isSyncing ? 'Attempting Sync...' : !isOnline ? 'Offline' : 'Sync Now'}</span>
                </button>
              </div>
            ) : (
              <div className="sync-status-box success">
                <CheckCircle2 size={24} className="text-green" />
                <div className="sync-status-text">
                  <strong>All local screening records synced</strong>
                  <p>Your local queue is empty. New patient intake entries will automatically save offline if connectivity drops.</p>
                </div>
              </div>
            )}

            {blockedRecords.length > 0 && (
              <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-secondary)' }}>
                  One-Time Recovery for Legacy Pre-Update Record(s) Missing Identity Reference:
                </div>
                {blockedRecords.map((rec) => {
                  const recInput = recoveryInputs[rec.id] || {};
                  return (
                    <div
                      key={rec.id}
                      style={{
                        border: '1px solid var(--color-border, #e2e8f0)',
                        borderRadius: '8px',
                        padding: '12px',
                        background: 'var(--color-surface-alt, rgba(248, 250, 252, 0.6))'
                      }}
                    >
                      <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: '4px' }}>
                        Recover Queued Screening: {rec.patientName || 'Patient'} {rec.age ? `(${rec.age}y` : ''}{rec.gender ? `, ${rec.gender})` : rec.age ? ')' : ''}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
                        Recorded: {formatDate(rec.created_at)} • Tx: <code>{rec.client_transaction_id}</code>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                        <input
                          type="text"
                          value={recInput.aadhaar || ''}
                          onChange={(e) => handleRecoveryFieldChange(rec.id, 'aadhaar', e.target.value)}
                          placeholder="Re-enter 12-digit Aadhaar (XXXX XXXX XXXX)"
                          maxLength={14}
                          disabled={recInput.isSubmitting}
                          aria-label={`Aadhaar for queued screening ${rec.client_transaction_id}`}
                          style={{ flex: '1 1 200px', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--color-border, #cbd5e1)', fontSize: '0.85rem' }}
                        />
                        <input
                          type="text"
                          value={recInput.patientName ?? ''}
                          onChange={(e) => handleRecoveryFieldChange(rec.id, 'patientName', e.target.value)}
                          placeholder="Patient Name"
                          disabled={recInput.isSubmitting}
                          aria-label={`Patient name for queued screening ${rec.client_transaction_id}`}
                          style={{ flex: '1 1 140px', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--color-border, #cbd5e1)', fontSize: '0.85rem' }}
                        />
                        <button
                          type="button"
                          onClick={() => handleRecoverBlockedRecord(rec)}
                          disabled={recInput.isSubmitting || isSyncing}
                          className="btn-sync-now"
                          style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                        >
                          <RefreshCw size={14} className={recInput.isSubmitting ? 'spinner' : ''} />
                          <span>{recInput.isSubmitting ? 'Linking...' : isOnline ? 'Link Identity & Sync' : 'Link Identity'}</span>
                        </button>
                      </div>
                      {recInput.error && (
                        <div style={{ marginTop: '6px', fontSize: '0.78rem', color: 'var(--color-danger)' }}>
                          {recInput.error}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {syncMessage && (
              <div className="sync-prototype-notice animate-fade-in">
                <Info size={16} className="notice-icon" />
                <span>{syncMessage}</span>
              </div>
            )}
          </div>
        </section>

      </div>

      {/* Section E: Recent Patients */}
      <section className="dashboard-card recent-patients-section">
        <div className="card-header">
          <div className="card-title-group">
            <History size={20} className="header-icon text-blue" />
            <h2 className="card-title">Recent Patients</h2>
          </div>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <Link to="/history" className="link-view-all">
              All Patients &rarr;
            </Link>
            <Link to="/screening" className="link-view-all">
              Start New +
            </Link>
          </div>
        </div>

        {isLoadingOverview ? (
          <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
            <RefreshCw size={20} className="spinner text-blue" style={{ margin: '0 auto 8px' }} />
            <p style={{ margin: 0, fontSize: '0.9rem' }}>Loading recent patient screenings...</p>
          </div>
        ) : recentPatients.length > 0 ? (
          <div className="recent-patients-grid">
            {recentPatients.map((patient) => (
              <div key={patient.patient_id} className="patient-summary-card">
                <div className="patient-card-header">
                  <div>
                    <span className="patient-id-badge">{patient.patient_id}</span>
                    <h3 className="patient-card-name">{patient.name || 'Unnamed Patient'}</h3>
                  </div>
                  {renderRiskBadge(patient.highest_risk)}
                </div>

                <div className="patient-card-body">
                  <div className="patient-detail-line">
                    <span>Demographics:</span>
                    <strong>{patient.gender ? patient.gender.charAt(0).toUpperCase() + patient.gender.slice(1) : 'N/A'} • {patient.age ? `${patient.age} yrs` : 'Age N/A'}</strong>
                  </div>
                  <div className="patient-detail-line">
                    <span>Last Screened:</span>
                    <strong>{formatDate(patient.latest_screening_date)}</strong>
                  </div>
                  <div className="patient-detail-line">
                    <span>Total Visits:</span>
                    <strong>{patient.screening_count || 0} Visit(s)</strong>
                  </div>
                </div>

                <div className="patient-card-footer">
                  <button
                    type="button"
                    className="btn-card-attachments"
                    onClick={() => setSelectedAttachmentPatient({
                      patientId: patient.patient_id,
                      patientName: patient.name,
                      highestRisk: patient.highest_risk,
                      gender: patient.gender,
                      age: patient.age,
                      lastScreened: formatDate(patient.latest_screening_date),
                      visitCount: patient.screening_count || 0
                    })}
                    title={`View attachments for ${patient.name}`}
                  >
                    <Paperclip size={13} />
                    <span>View Attachments</span>
                  </button>
                  <Link to="/screening" className="btn-card-action">
                    <span>New Screening Visit</span>
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state-card">
            <User size={32} className="empty-icon" />
            <h3>No recent screenings yet</h3>
            <p>Start your first patient screening in your community location.</p>
            <Link to="/screening" className="btn-primary-sm">
              + Start Screening
            </Link>
          </div>
        )}
      </section>

      {/* Section G & H: Quick Actions & Workflow Reminder */}
      <footer className="dashboard-footer-row">
        {/* Quick Actions */}
        <div className="dashboard-card quick-actions-card">
          <h3 className="quick-title">Quick Actions</h3>
          <div className="quick-actions-btns">
            <Link to="/screening" className="quick-btn primary">
              <Plus size={16} /> New Screening
            </Link>
            <Link to="/history" className="quick-btn">
              <History size={16} /> Patient History
            </Link>
            <Link to="/attachments" className="quick-btn">
              <Paperclip size={16} /> Attachments
            </Link>
            <button type="button" onClick={handleSyncClick} disabled={!isOnline || isSyncing} className="quick-btn">
              <RefreshCw size={16} className={isSyncing ? 'spinner' : ''} /> Sync Queue ({unsyncedCount})
            </button>
          </div>
        </div>

        {/* Workflow Reminder */}
        <div className="dashboard-card workflow-reminder-card">
          <div className="reminder-header">
            <ShieldCheck size={18} className="reminder-icon" />
            <h3>Community Screening Workflow Reminder</h3>
          </div>
          <p className="reminder-text">
            Record accurate patient measurements and review high-risk screening results for appropriate PHC referral or follow-up.
          </p>
        </div>
      </footer>

      {/* ASHA Patient Attachments Modal */}
      {selectedAttachmentPatient && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedAttachmentPatient(null)}
          role="presentation"
        >
          <div
            className="asha-att-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="asha-att-patient-title"
          >
            <header className="asha-att-modal-header">
              <div className="asha-att-patient-info">
                <div className="asha-att-name-row">
                  <h3 id="asha-att-patient-title" className="asha-att-patient-name">
                    {selectedAttachmentPatient.patientName || 'Unnamed Patient'}
                  </h3>
                  <span className="patient-id-badge">{selectedAttachmentPatient.patientId}</span>
                  {renderRiskBadge(selectedAttachmentPatient.highestRisk)}
                </div>
                <div className="asha-att-patient-meta">
                  <span>Demographics: <strong>{selectedAttachmentPatient.gender ? selectedAttachmentPatient.gender.charAt(0).toUpperCase() + selectedAttachmentPatient.gender.slice(1) : 'N/A'} • {selectedAttachmentPatient.age} yrs</strong></span>
                  <span>&bull;</span>
                  <span>Last Screened: <strong>{selectedAttachmentPatient.lastScreened}</strong></span>
                  <span>&bull;</span>
                  <span>Total Visits: <strong>{selectedAttachmentPatient.visitCount}</strong></span>
                </div>
              </div>
              <button
                type="button"
                className="asha-att-close-btn"
                onClick={() => setSelectedAttachmentPatient(null)}
                aria-label="Close attachments view"
              >
                <X size={20} />
              </button>
            </header>

            <div className="asha-att-modal-body">
              <PatientAttachments
                key={selectedAttachmentPatient.patientId}
                patientId={selectedAttachmentPatient.patientId}
              />
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default Home;
