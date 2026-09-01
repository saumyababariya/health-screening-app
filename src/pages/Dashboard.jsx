import React, { useState } from 'react';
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
  Filter 
} from 'lucide-react';
import { patientRecords, summaryStats } from '../data/dummyData';
import './Dashboard.css';

// Reusable Empty State Component
const EmptyState = ({ title, description }) => (
  <div className="dash-empty-state">
    <div className="dash-empty-icon">
      <ShieldCheck size={28} />
    </div>
    <div className="dash-empty-title">{title || "No Patients Found"}</div>
    <div className="dash-empty-desc">
      {description || "There are currently no patient screening records matching this criteria."}
    </div>
  </div>
);

const Dashboard = () => {
  // Demo state to toggle empty state preview for testing/demonstration
  const [showEmptyAlerts, setShowEmptyAlerts] = useState(false);

  // Filter high-risk patients for priority alerts
  const highRiskPatients = patientRecords.filter(p => p.overallStatus === 'High');

  // Helper for risk badge styling with icons
  const renderRiskBadge = (level, probability) => {
    if (level === 'High') {
      return (
        <span className="badge-risk badge-high">
          <AlertTriangle size={13} /> High {probability ? `(${probability}%)` : ''}
        </span>
      );
    }
    if (level === 'Medium') {
      return (
        <span className="badge-risk badge-medium">
          <AlertCircle size={13} /> Medium {probability ? `(${probability}%)` : ''}
        </span>
      );
    }
    return (
      <span className="badge-risk badge-low">
        <CheckCircle2 size={13} /> Low {probability ? `(${probability}%)` : ''}
      </span>
    );
  };

  return (
    <div className="dash-shell-container animate-fade-in">
      {/* 1. Dashboard Header */}
      <header className="dash-shell-header">
        <div className="dash-title-wrapper">
          <h1>Supervisor Dashboard</h1>
          <p className="dash-subtitle-text">Community Non-Communicable Disease Screening Overview</p>
          <div className="dash-meta-info">
            <span><Calendar size={15} /> {summaryStats.lastUpdated}</span>
            <span>&bull;</span>
            <span><Building2 size={15} /> {summaryStats.sector}</span>
          </div>
        </div>
        <Link to="/" className="dash-home-btn">
          <ArrowLeft size={16} /> Back to Home
        </Link>
      </header>

      {/* 2. Summary Statistics Cards */}
      <section className="dash-stats-row">
        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Total Screened</div>
            <div className="dash-stat-icon-wrapper icon-total">
              <Users size={20} />
            </div>
          </div>
          <div className="dash-stat-num">{summaryStats.totalScreened}</div>
          <div className="dash-stat-desc">Active Community Screening Records</div>
        </div>

        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">High Risk</div>
            <div className="dash-stat-icon-wrapper icon-high">
              <AlertTriangle size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-high">{summaryStats.highRisk}</div>
          <div className="dash-stat-desc">Urgent Clinical Attention Required</div>
        </div>

        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Medium Risk</div>
            <div className="dash-stat-icon-wrapper icon-med">
              <AlertCircle size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-med">{summaryStats.mediumRisk}</div>
          <div className="dash-stat-desc">Lifestyle Counseling & Follow-up</div>
        </div>

        <div className="dash-stat-box">
          <div className="dash-stat-top">
            <div className="dash-stat-title">Low Risk</div>
            <div className="dash-stat-icon-wrapper icon-low">
              <CheckCircle2 size={20} />
            </div>
          </div>
          <div className="dash-stat-num num-low">{summaryStats.lowRisk}</div>
          <div className="dash-stat-desc">Routine Preventive Monitoring</div>
        </div>
      </section>

      {/* 3. High-Risk Priority Alerts */}
      <section className="dash-card dash-alerts-card">
        <div className="dash-card-header dash-alerts-header">
          <h2 className="dash-card-title dash-alerts-title">
            <AlertTriangle size={22} />
            <span>High-Risk Priority Alerts</span>
            <span className="dash-alert-pill-count">
              {showEmptyAlerts ? 0 : highRiskPatients.length} Active Priority Alerts
            </span>
          </h2>
          <button
            type="button"
            onClick={() => setShowEmptyAlerts(!showEmptyAlerts)}
            style={{
              fontSize: '0.8rem',
              fontWeight: '600',
              padding: '6px 12px',
              backgroundColor: '#f1f5f9',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              cursor: 'pointer',
              color: '#475569',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <Filter size={14} />
            {showEmptyAlerts ? 'Show Active Alerts' : 'Demo Empty State'}
          </button>
        </div>

        {showEmptyAlerts ? (
          <EmptyState
            title="No High-Risk Priority Alerts Found"
            description="All screened community members are currently low to medium risk. No urgent clinical intervention is required at this time."
          />
        ) : (
          <div className="dash-alert-grid">
            {highRiskPatients.map((patient) => {
              const highDiseases = [];
              if (patient.diabetes.riskLevel === 'High') highDiseases.push('Diabetes');
              if (patient.hypertension.riskLevel === 'High') highDiseases.push('Hypertension');
              if (patient.cvd.riskLevel === 'High') highDiseases.push('CVD');

              const allFactors = [
                ...patient.diabetes.factors,
                ...patient.hypertension.factors,
                ...patient.cvd.factors
              ].filter(f => f !== 'None');

              return (
                <div key={patient.patientId} className="dash-alert-card">
                  <div className="dash-alert-main">
                    <div className="dash-alert-id">
                      Patient {patient.patientId} • Age {patient.age} ({patient.gender})
                    </div>
                    <div className="dash-alert-concern">
                      Primary Clinical Concern: {highDiseases.join(' & ')}
                    </div>
                    <div className="dash-alert-factors">
                      <strong>Contributing Factors:</strong> {allFactors.slice(0, 3).join(', ')}
                    </div>
                  </div>
                  <div>
                    {renderRiskBadge('High', null)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Risk Trends & Community Analytics Section */}
      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <TrendingUp size={22} />
            <span>Disease Risk Distribution & Analytics</span>
          </h2>
        </div>

        <div className="dash-trends-grid">
          {/* Diabetes Distribution */}
          <div className="dash-trend-block">
            <div className="dash-trend-label">Diabetes Risk Breakdown (Total: 124)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '11%' }} title="High: 14 (11%)"></div>
              <div className="dash-bar-med" style={{ width: '26%' }} title="Medium: 32 (26%)"></div>
              <div className="dash-bar-low" style={{ width: '63%' }} title="Low: 78 (63%)"></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#ef4444' }}></span>
                High (11%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#f59e0b' }}></span>
                Medium (26%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#10b981' }}></span>
                Low (63%)
              </div>
            </div>
          </div>

          {/* Hypertension Distribution */}
          <div className="dash-trend-block">
            <div className="dash-trend-label">Hypertension Risk Breakdown (Total: 124)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '18%' }} title="High: 22 (18%)"></div>
              <div className="dash-bar-med" style={{ width: '39%' }} title="Medium: 48 (39%)"></div>
              <div className="dash-bar-low" style={{ width: '43%' }} title="Low: 54 (43%)"></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#ef4444' }}></span>
                High (18%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#f59e0b' }}></span>
                Medium (39%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#10b981' }}></span>
                Low (43%)
              </div>
            </div>
          </div>

          {/* CVD Distribution */}
          <div className="dash-trend-block">
            <div className="dash-trend-label">Cardiovascular (CVD) Risk Breakdown (Total: 124)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '10%' }} title="High: 12 (10%)"></div>
              <div className="dash-bar-med" style={{ width: '23%' }} title="Medium: 28 (23%)"></div>
              <div className="dash-bar-low" style={{ width: '67%' }} title="Low: 84 (67%)"></div>
            </div>
            <div className="dash-legend-row">
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#ef4444' }}></span>
                High (10%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#f59e0b' }}></span>
                Medium (23%)
              </div>
              <div className="dash-legend-item">
                <span className="dash-legend-dot" style={{ backgroundColor: '#10b981' }}></span>
                Low (67%)
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Patient Screening Records */}
      <section className="dash-card">
        <div className="dash-card-header">
          <h2 className="dash-card-title">
            <Activity size={22} />
            <span>Recent Patient Screening Records</span>
          </h2>
          <span style={{ fontSize: '0.85rem', color: '#64748b' }}>
            Showing {patientRecords.length} recent patient records
          </span>
        </div>

        <div className="dash-table-wrapper">
          <table className="dash-patient-table">
            <thead>
              <tr>
                <th>Patient ID</th>
                <th>Age / Gender</th>
                <th>Diabetes Risk</th>
                <th>Hypertension Risk</th>
                <th>CVD Risk</th>
                <th>Overall Status</th>
              </tr>
            </thead>
            <tbody>
              {patientRecords.map((patient) => (
                <tr key={patient.patientId}>
                  <td><strong>{patient.patientId}</strong></td>
                  <td>{patient.age}y ({patient.gender})</td>
                  <td>
                    {renderRiskBadge(patient.diabetes.riskLevel, patient.diabetes.probability)}
                    <div className="dash-cell-factors">{patient.diabetes.factors.join(', ')}</div>
                  </td>
                  <td>
                    {renderRiskBadge(patient.hypertension.riskLevel, patient.hypertension.probability)}
                    <div className="dash-cell-factors">{patient.hypertension.factors.join(', ')}</div>
                  </td>
                  <td>
                    {renderRiskBadge(patient.cvd.riskLevel, patient.cvd.probability)}
                    <div className="dash-cell-factors">{patient.cvd.factors.join(', ')}</div>
                  </td>
                  <td>
                    {renderRiskBadge(patient.overallStatus, null)}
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
