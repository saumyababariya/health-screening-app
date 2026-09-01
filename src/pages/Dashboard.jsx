import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { patientRecords, summaryStats, diseaseBreakdown } from '../data/dummyData';
import './Dashboard.css';

// Reusable Empty State Component
const EmptyState = ({ title, description }) => (
  <div className="dash-empty-state">
    <div className="dash-empty-icon">🛡️</div>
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

  // Helper for risk badge styling
  const renderRiskBadge = (level, probability) => {
    const riskClass = level === 'High' ? 'badge-high' : level === 'Medium' ? 'badge-medium' : 'badge-low';
    return (
      <span className={`badge-risk ${riskClass}`}>
        {level} {probability ? `(${probability}%)` : ''}
      </span>
    );
  };

  return (
    <div className="dash-shell-container">
      {/* 1. Dashboard Header */}
      <header className="dash-shell-header">
        <div className="dash-title-wrapper">
          <h1>Supervisor Dashboard</h1>
          <p className="dash-subtitle-text">Community Health Screening Overview</p>
          <div className="dash-meta-info">
            📅 {summaryStats.lastUpdated} &nbsp;•&nbsp; 📍 {summaryStats.sector}
          </div>
        </div>
        <Link to="/" className="dash-home-btn">
          ← Back to Home
        </Link>
      </header>

      {/* 2. Summary Statistics Cards */}
      <section className="dash-stats-row">
        <div className="dash-stat-box stat-total">
          <div className="dash-stat-title">Total Patients Screened</div>
          <div className="dash-stat-num">{summaryStats.totalScreened}</div>
          <div className="dash-stat-desc">Community Screening Records</div>
        </div>

        <div className="dash-stat-box stat-high">
          <div className="dash-stat-title">High Risk Patients</div>
          <div className="dash-stat-num num-high">{summaryStats.highRisk}</div>
          <div className="dash-stat-desc">Urgent Medical Attention Required</div>
        </div>

        <div className="dash-stat-box stat-med">
          <div className="dash-stat-title">Medium Risk Patients</div>
          <div className="dash-stat-num num-med">{summaryStats.mediumRisk}</div>
          <div className="dash-stat-desc">Lifestyle Counseling & Monitoring</div>
        </div>

        <div className="dash-stat-box stat-low">
          <div className="dash-stat-title">Low Risk Patients</div>
          <div className="dash-stat-num num-low">{summaryStats.lowRisk}</div>
          <div className="dash-stat-desc">Routine Community Health Screening</div>
        </div>
      </section>

      {/* 3. High-Risk Priority Alerts */}
      <section className="dash-card dash-alerts-card">
        <div className="dash-card-header dash-alerts-header">
          <h2 className="dash-card-title dash-alerts-title">
            <span>🚨 High-Risk Priority Alerts</span>
            <span className="dash-alert-pill-count">
              {showEmptyAlerts ? 0 : highRiskPatients.length} Active Alerts
            </span>
          </h2>
          <button
            type="button"
            onClick={() => setShowEmptyAlerts(!showEmptyAlerts)}
            style={{
              fontSize: '0.8rem',
              padding: '4px 10px',
              backgroundColor: '#f1f5f9',
              border: '1px solid #cbd5e1',
              borderRadius: '6px',
              cursor: 'pointer',
              color: '#475569'
            }}
          >
            {showEmptyAlerts ? 'Show Fake Alerts' : 'Demo Empty State'}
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
              // Determine top high-risk diseases for alert summary
              const highDiseases = [];
              if (patient.diabetes.riskLevel === 'High') highDiseases.push('Diabetes');
              if (patient.hypertension.riskLevel === 'High') highDiseases.push('Hypertension');
              if (patient.cvd.riskLevel === 'High') highDiseases.push('CVD');

              // Aggregate factors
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
                      High Risk: {highDiseases.join(' & ')}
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
          <h2 className="dash-card-title">📊 Risk Trends & Disease Distribution</h2>
        </div>

        <div className="dash-trends-grid">
          {/* Diabetes Distribution */}
          <div className="dash-trend-block">
            <div className="dash-trend-label">Diabetes Risk Breakdown (Total: 124)</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '11%' }} title="High: 14"></div>
              <div className="dash-bar-med" style={{ width: '26%' }} title="Medium: 32"></div>
              <div className="dash-bar-low" style={{ width: '63%' }} title="Low: 78"></div>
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
              <div className="dash-bar-high" style={{ width: '18%' }} title="High: 22"></div>
              <div className="dash-bar-med" style={{ width: '39%' }} title="Medium: 48"></div>
              <div className="dash-bar-low" style={{ width: '43%' }} title="Low: 54"></div>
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
            <div className="dash-trend-label">Cardiovascular Disease (CVD) Risk Breakdown</div>
            <div className="dash-bar-container">
              <div className="dash-bar-high" style={{ width: '10%' }} title="High: 12"></div>
              <div className="dash-bar-med" style={{ width: '23%' }} title="Medium: 28"></div>
              <div className="dash-bar-low" style={{ width: '67%' }} title="Low: 84"></div>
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
          <h2 className="dash-card-title">📋 Patient Screening Records</h2>
          <span style={{ fontSize: '0.85rem', color: '#64748b' }}>
            Showing {patientRecords.length} recent screening records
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
