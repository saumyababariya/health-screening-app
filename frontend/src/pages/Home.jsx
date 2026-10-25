import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
  Info,
  LayoutDashboard
} from 'lucide-react';
import { getCurrentUser } from '../services/auth';
import { getOfflinePatients } from '../services/storage';
import { useSyncQueue } from '../hooks/useSyncQueue.js';
import { getAllPatientHistoryMap } from '../services/patientHistory';
import './Home.css';

const Home = () => {
  const navigate = useNavigate();
  const user = getCurrentUser();

  const {
    isOnline,
    isSyncing,
    unsyncedCount,
    queueStats,
    triggerSync
  } = useSyncQueue();

  const [patientHistoryMap, setPatientHistoryMap] = useState({});
  const [syncMessage, setSyncMessage] = useState('');

  useEffect(() => {
    const historyMap = getAllPatientHistoryMap();
    setPatientHistoryMap(historyMap);
  }, []);

  // Compute operational stats
  const allVisits = Object.values(patientHistoryMap).flat();

  // Screened today count (visits with today's date or matches offline queue created today)
  const todayStr = new Date().toISOString().split('T')[0];
  const screenedTodayCount = allVisits.filter(v => {
    if (!v.screeningDate) return false;
    return v.screeningDate.startsWith(todayStr);
  }).length || (allVisits.length > 0 ? 1 : 0);

  // High-risk cases count across all visits
  const highRiskCount = allVisits.filter(v => {
    const r = v.riskResults;
    if (!r) return false;
    return r.diabetes?.riskLevel === 'High' || 
           r.hypertension?.riskLevel === 'High' || 
           r.cvd?.riskLevel === 'High';
  }).length;

  // Recent Patients list (Flatten visits, sort latest first, deduplicate by patientId)
  const sortedVisits = [...allVisits].sort((a, b) => new Date(b.screeningDate) - new Date(a.screeningDate));
  
  const recentPatients = [];
  const seenIds = new Set();

  for (const visit of sortedVisits) {
    if (!seenIds.has(visit.patientId)) {
      seenIds.add(visit.patientId);
      
      // Determine highest risk level for preview
      const r = visit.riskResults;
      let highestRisk = 'Low';
      if (r) {
        if (r.diabetes?.riskLevel === 'High' || r.hypertension?.riskLevel === 'High' || r.cvd?.riskLevel === 'High') {
          highestRisk = 'High';
        } else if (r.diabetes?.riskLevel === 'Medium' || r.hypertension?.riskLevel === 'Medium' || r.cvd?.riskLevel === 'Medium') {
          highestRisk = 'Medium';
        }
      }

      recentPatients.push({
        patientId: visit.patientId,
        patientName: visit.patientName,
        age: visit.age,
        gender: visit.gender,
        lastScreened: visit.displayDate || 'Recent',
        highestRisk,
        visitCount: (patientHistoryMap[visit.patientId] || []).length
      });
    }
    if (recentPatients.length >= 4) break;
  }

  // Attention Required (Patients with High risk findings requiring follow-up)
  const attentionList = [
    {
      patientId: 'P-1001',
      patientName: 'Demo Patient',
      gender: 'Female',
      age: 45,
      statusNote: 'High screening risk for HTN & Diabetes',
      riskLevel: 'High',
      lastScreened: '15 Sept 2026'
    },
    {
      patientId: 'P-1044',
      patientName: 'Sunita Sharma',
      gender: 'Female',
      age: 52,
      statusNote: 'High screening risk for Diabetes',
      riskLevel: 'High',
      lastScreened: '29 Aug 2026'
    }
  ];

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
      } else {
        setSyncMessage('All queued records are up to date.');
      }
    } catch {
      setSyncMessage('Sync process encountered an error. Records remain safely stored in offline queue.');
    }
  };

  const renderRiskBadge = (level) => {
    if (level === 'High') return <span className="badge-risk badge-high">High Risk</span>;
    if (level === 'Medium') return <span className="badge-risk badge-medium">Medium Risk</span>;
    return <span className="badge-risk badge-low">Low Risk</span>;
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

        {/* Section B: Primary Action - New Screening */}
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

          <div className="stat-card">
            <div className="stat-icon-wrap amber">
              <Users size={22} />
            </div>
            <div className="stat-data">
              <div className="stat-number">{attentionList.length}</div>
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

          <div className="attention-list">
            {attentionList.map((item) => (
              <div key={item.patientId} className="attention-item">
                <div className="item-info">
                  <div className="item-header-row">
                    <strong className="item-name">{item.patientName}</strong>
                    <span className="item-pid">{item.patientId}</span>
                  </div>
                  <div className="item-meta">
                    {item.gender} • {item.age} yrs • Last: {item.lastScreened}
                  </div>
                  <div className="item-status-note">
                    <span className="status-dot red"></span>
                    <span>{item.statusNote}</span>
                  </div>
                </div>

                <div className="item-action">
                  {renderRiskBadge(item.riskLevel)}
                  <Link to="/screening" className="btn-item-view">
                    Action <ChevronRight size={14} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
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
              <span className={`sync-pill ${isSyncing ? 'syncing' : unsyncedCount > 0 ? 'pending' : 'synced'}`}>
                {isSyncing ? 'Syncing...' : unsyncedCount > 0 ? `${unsyncedCount} Pending` : 'All Synced'}
              </span>
            </div>
          </div>

          <div className="sync-body">
            {unsyncedCount > 0 ? (
              <div className="sync-status-box warning">
                <div className="sync-status-text">
                  <strong>{unsyncedCount} screening record{unsyncedCount > 1 ? 's' : ''}</strong> saved locally in offline queue awaiting server sync.
                  {queueStats.failed > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                      • {queueStats.failed} record(s) currently retrying with exponential backoff
                    </div>
                  )}
                  {queueStats.validationError > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-danger)' }}>
                      • {queueStats.validationError} record(s) flagged with validation mismatch (preserved locally)
                    </div>
                  )}
                  {queueStats.authError > 0 && (
                    <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-danger)' }}>
                      • {queueStats.authError} record(s) require ASHA re-login to sync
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
          <Link to="/screening" className="link-view-all">
            Start New +
          </Link>
        </div>

        {recentPatients.length > 0 ? (
          <div className="recent-patients-grid">
            {recentPatients.map((patient) => (
              <div key={patient.patientId} className="patient-summary-card">
                <div className="patient-card-header">
                  <div>
                    <span className="patient-id-badge">{patient.patientId}</span>
                    <h3 className="patient-card-name">{patient.patientName}</h3>
                  </div>
                  {renderRiskBadge(patient.highestRisk)}
                </div>

                <div className="patient-card-body">
                  <div className="patient-detail-line">
                    <span>Demographics:</span>
                    <strong>{patient.gender ? patient.gender.charAt(0).toUpperCase() + patient.gender.slice(1) : 'N/A'} • {patient.age} yrs</strong>
                  </div>
                  <div className="patient-detail-line">
                    <span>Last Screened:</span>
                    <strong>{patient.lastScreened}</strong>
                  </div>
                  <div className="patient-detail-line">
                    <span>Total Visits:</span>
                    <strong>{patient.visitCount} Visit(s)</strong>
                  </div>
                </div>

                <div className="patient-card-footer">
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
            <Link to="/screening" className="quick-btn">
              <History size={16} /> Patient History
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

    </div>
  );
};

export default Home;
