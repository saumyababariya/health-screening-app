import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  Users, 
  AlertTriangle, 
  TrendingUp, 
  CheckCircle2, 
  AlertCircle, 
  ArrowLeft, 
  ShieldCheck, 
  Activity, 
  Building2, 
  Calendar, 
  Filter,
  RefreshCw,
  Clock,
  UserCheck
} from 'lucide-react';
import { patientRecords } from '../data/dummyData';
import { getCurrentUser } from '../services/auth';
import { useSyncQueue } from '../hooks/useSyncQueue.js';
import './Dashboard.css';

const Dashboard = () => {
  const user = getCurrentUser();
  const {
    isOnline,
    isSyncing,
    unsyncedCount,
    queueStats,
    triggerSync
  } = useSyncQueue();

  const [dateFilter, setDateFilter] = useState('Today');
  const [riskFilter, setRiskFilter] = useState('All');
  const [ashaFilter, setAshaFilter] = useState('All');

  // Filter high-risk patients for priority alerts
  const highRiskPatients = patientRecords.filter(p => p.overallStatus === 'High');

  // Helper for risk badge styling with icons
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
    return (
      <span className="badge-risk badge-low">
        <CheckCircle2 size={13} /> Low Risk
      </span>
    );
  };

  return (
    <div className="dash-shell-container animate-fade-in">
      {/* 1. Dashboard Header */}
      <header className="dash-shell-header">
        <div className="dash-title-wrapper">
          <h1>Supervisor Dashboard</h1>
          <p className="dash-subtitle-text">Community NCD Screening Overview</p>
          <div className="dash-meta-info">
            <span><UserCheck size={15} /> {user?.name || 'Supervisor'} ({user?.userId})</span>
            <span>&bull;</span>
            <span><ShieldCheck size={15} /> {user?.role}</span>
          </div>
        </div>
      </header>

      {/* Basic Filters */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '24px', flexWrap: 'wrap' }}>
        <select className="dash-filter-select" value={dateFilter} onChange={e => setDateFilter(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text)'}}>
          <option>Today</option>
          <option>This Week</option>
          <option>All</option>
        </select>
        <select className="dash-filter-select" value={riskFilter} onChange={e => setRiskFilter(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text)'}}>
          <option>All Risks</option>
          <option>Low</option>
          <option>Medium</option>
          <option>High</option>
        </select>
        <select className="dash-filter-select" value={ashaFilter} onChange={e => setAshaFilter(e.target.value)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text)'}}>
          <option>All ASHAs</option>
          <option>Demo ASHA</option>
        </select>
      </div>

      {/* 2. Today's Overview Statistics */}
      <section className="dash-stats-row">
        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Patients Screened</div>
            <div className="dash-stat-icon-wrapper icon-total">
              <Users size={20} />
            </div>
          </div>
          <div className="dash-stat-num">48</div>
          <div className="dash-stat-desc">Today's total screenings</div>
        </div>

        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">High Screening Risk</div>
            <div className="dash-stat-icon-wrapper icon-high">
              <AlertTriangle size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-high">7</div>
          <div className="dash-stat-desc">Urgent clinical review needed</div>
        </div>

        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Follow-ups Pending</div>
            <div className="dash-stat-icon-wrapper icon-med">
              <Clock size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-med">11</div>
          <div className="dash-stat-desc">Waiting for ASHA action</div>
        </div>

        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Pending Sync</div>
            <div className="dash-stat-icon-wrapper icon-low">
              <RefreshCw size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-low">{unsyncedCount}</div>
          <div className="dash-stat-desc">{unsyncedCount === 0 ? 'All local records synced' : 'Records in offline IndexedDB queue awaiting sync'}</div>
        </div>
      </section>

      {/* 3. Follow-up & Sync Status */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '24px', marginBottom: '28px' }}>
        <section className="dash-card" style={{ marginBottom: 0 }}>
          <div className="dash-card-header">
            <h2 className="dash-card-title"><Clock size={20} /> Follow-up Monitoring</h2>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--color-border)'}}>
            <span style={{ color: 'var(--color-text-secondary)'}}>Pending Workflow:</span>
            <strong style={{ color: 'var(--color-text)'}}>7</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--color-border)'}}>
            <span style={{ color: 'var(--color-text-secondary)'}}>In Progress:</span>
            <strong style={{ color: 'var(--color-text)'}}>3</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0'}}>
            <span style={{ color: 'var(--color-text-secondary)'}}>Completed:</span>
            <strong style={{ color: 'var(--color-text)'}}>21</strong>
          </div>
        </section>

        <section className="dash-card" style={{ marginBottom: 0 }}>
          <div className="dash-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="dash-card-title"><RefreshCw size={20} /> Data Synchronization</h2>
            <span className={`sync-pill ${isOnline ? 'online' : 'offline'}`} style={{ fontSize: '0.75rem', padding: '3px 8px', borderRadius: '4px' }}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <div style={{ padding: '16px', backgroundColor: 'var(--color-primary-lightest)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)'}}>
            <h3 style={{ margin: '0 0 8px 0', color: 'var(--color-primary)'}}>
              Pending Uploads: {unsyncedCount}
            </h3>
            <p style={{ margin: '0 0 10px 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
              Queue breakdown: <strong>{queueStats.pending}</strong> pending, <strong>{queueStats.synced}</strong> synced, <strong>{queueStats.failed}</strong> retrying.
              {queueStats.validationError > 0 && <span style={{ color: 'var(--color-danger)' }}> ({queueStats.validationError} validation errors)</span>}
              {queueStats.authError > 0 && <span style={{ color: 'var(--color-danger)' }}> ({queueStats.authError} auth errors)</span>}
            </p>
            <button
              type="button"
              onClick={() => triggerSync(true)}
              disabled={!isOnline || isSyncing}
              className="btn-sync-now"
              style={{ fontSize: '0.8rem', padding: '6px 12px' }}
              title={!isOnline ? "Sync disabled while offline" : isSyncing ? "Syncing..." : "Sync offline records"}
            >
              <RefreshCw size={14} className={isSyncing ? 'spinner' : ''} />
              <span>{isSyncing ? 'Syncing...' : 'Sync Queue'}</span>
            </button>
          </div>
        </section>
      </div>

      {/* 4. ASHA Worker Activity */}
      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <Users size={22} />
            <span>ASHA Worker Activity (Mock Data)</span>
          </h2>
        </div>
        <div className="dash-table-wrapper">
          <table className="dash-patient-table">
            <thead>
              <tr>
                <th>ASHA Worker</th>
                <th>Screened</th>
                <th>High Risk</th>
                <th>Follow-ups</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Demo ASHA Worker</strong></td>
                <td>12</td>
                <td><span style={{color: 'var(--color-danger)', fontWeight: 'bold'}}>3</span></td>
                <td>2</td>
              </tr>
              <tr>
                <td><strong>ASHA Worker 02</strong></td>
                <td>9</td>
                <td><span style={{color: 'var(--color-danger)', fontWeight: 'bold'}}>1</span></td>
                <td>3</td>
              </tr>
              <tr>
                <td><strong>ASHA Worker 03</strong></td>
                <td>15</td>
                <td><span style={{color: 'var(--color-danger)', fontWeight: 'bold'}}>2</span></td>
                <td>1</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. High-Risk Cases */}
      <section className="dash-card dash-alerts-card">
        <div className="dash-card-header dash-alerts-header">
          <h2 className="dash-card-title dash-alerts-title">
            <AlertTriangle size={22} />
            <span>High-Risk Cases</span>
          </h2>
        </div>

        <div className="dash-alert-grid">
          {highRiskPatients.slice(0, 3).map((patient) => {
            const highDiseases = [];
            if (patient.diabetes.riskLevel === 'High') highDiseases.push('Diabetes: High');
            if (patient.hypertension.riskLevel === 'High') highDiseases.push('Hypertension: High');
            if (patient.cvd.riskLevel === 'High') highDiseases.push('CVD: High');

            return (
              <div key={patient.patientId} className="dash-alert-card">
                <div className="dash-alert-main">
                  <div className="dash-alert-id">
                    {patient.patientId} • {patient.patientName || 'Demo Patient'}
                  </div>
                  <div className="dash-alert-concern">
                    {highDiseases.join(' | ')}
                  </div>
                  <div className="dash-alert-factors">
                    ASHA: <strong>Demo ASHA Worker</strong> • Date: <strong>Today</strong>
                  </div>
                </div>
                <div>
                  <span style={{ padding: '6px 12px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', fontSize: '0.8rem', fontWeight: 'bold', color: 'var(--color-text)'}}>
                    Status: Follow-up Required
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Risk Trends & Community Analytics Section */}
      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <TrendingUp size={22} />
            <span>Screening Risk Distribution</span>
          </h2>
        </div>

        <div className="dash-trends-grid">
          <div className="dash-trend-block">
            <div className="dash-trend-label">Diabetes Screening Risk (Total: 48)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '11%' }}></div>
              <div className="dash-bar-med" style={{ width: '26%' }}></div>
              <div className="dash-bar-low" style={{ width: '63%' }}></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-danger)' }}></span>
                High (11%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }}></span>
                Medium (26%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-success)' }}></span>
                Low (63%)
              </div>
            </div>
          </div>

          <div className="dash-trend-block">
            <div className="dash-trend-label">Hypertension Screening Risk (Total: 48)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '18%' }}></div>
              <div className="dash-bar-med" style={{ width: '39%' }}></div>
              <div className="dash-bar-low" style={{ width: '43%' }}></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-danger)' }}></span>
                High (18%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }}></span>
                Medium (39%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-success)' }}></span>
                Low (43%)
              </div>
            </div>
          </div>

          <div className="dash-trend-block">
            <div className="dash-trend-label">Cardiovascular (CVD) Screening Risk (Total: 48)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '10%' }}></div>
              <div className="dash-bar-med" style={{ width: '23%' }}></div>
              <div className="dash-bar-low" style={{ width: '67%' }}></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-danger)' }}></span>
                High (10%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-warning)' }}></span>
                Medium (23%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: 'var(--color-success)' }}></span>
                Low (67%)
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Patient Screening Records / Recent Screenings */}
      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <Activity size={22} />
            <span>Recent Screenings</span>
          </h2>
        </div>

        <div className="dash-table-wrapper">
          <table className="dash-patient-table">
            <thead>
              <tr>
                <th>Patient ID</th>
                <th>Patient</th>
                <th>ASHA Worker</th>
                <th>Date</th>
                <th>Overall Risk</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {patientRecords.slice(0, 5).map((patient) => (
                <tr key={patient.patientId}>
                  <td><strong>{patient.patientId}</strong></td>
                  <td>{patient.patientName || 'Demo Patient'}</td>
                  <td>Demo ASHA Worker</td>
                  <td>Today</td>
                  <td>
                    {renderRiskBadge(patient.overallStatus)}
                  </td>
                  <td>
                    <span style={{ padding: '4px 8px', backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: '4px', fontSize: '0.8rem'}}>
                      {patient.overallStatus === 'High' ? 'Follow-up' : 'Completed'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default Dashboard;
