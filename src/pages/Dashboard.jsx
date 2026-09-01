import React from 'react';
import { Link } from 'react-router-dom';
import './Dashboard.css';

const Dashboard = () => {
  return (
    <div className="dash-wireframe-container">
      {/* 1. Dashboard Header */}
      <header className="dash-header">
        <div className="dash-title-group">
          <h1>Supervisor Dashboard</h1>
          <p className="dash-subtitle">Community Health Screening Overview</p>
          <span className="dash-wireframe-badge">[Wireframe - Supervisor View]</span>
        </div>
        <Link to="/" className="dash-back-link">
          ← Back to Home
        </Link>
      </header>

      {/* 2. Filters Section */}
      <section className="dash-filters-card">
        <h2 className="dash-section-title">
          <span>Search & Filter Patient Records</span>
          <span style={{ fontSize: '0.75rem', color: '#6c757d', fontWeight: 'normal' }}>
            [Placeholder Controls]
          </span>
        </h2>
        <div className="dash-filters-grid">
          <div>
            <input
              type="text"
              className="dash-filter-input"
              placeholder="🔍 Search Patient ID or Name..."
              readOnly
            />
          </div>
          <div>
            <select className="dash-filter-select" disabled>
              <option>Filter by Risk Level (All)</option>
              <option>High Risk</option>
              <option>Medium Risk</option>
              <option>Low Risk</option>
            </select>
          </div>
          <div>
            <select className="dash-filter-select" disabled>
              <option>Filter by Disease Type (All)</option>
              <option>Diabetes</option>
              <option>Hypertension</option>
              <option>Cardiovascular Disease (CVD)</option>
            </select>
          </div>
        </div>
      </section>

      {/* 3. Summary Statistics Section */}
      <section className="dash-stats-grid">
        <div className="dash-stat-card total-border">
          <div className="dash-stat-label">Total Patients Screened</div>
          <div className="dash-stat-value">124</div>
          <div className="dash-stat-subtext">Community Total</div>
        </div>
        <div className="dash-stat-card high-risk-border">
          <div className="dash-stat-label">High Risk Patients</div>
          <div className="dash-stat-value" style={{ color: '#dc3545' }}>18</div>
          <div className="dash-stat-subtext">Requires Urgent Follow-up</div>
        </div>
        <div className="dash-stat-card med-risk-border">
          <div className="dash-stat-label">Medium Risk Patients</div>
          <div className="dash-stat-value" style={{ color: '#d97706' }}>42</div>
          <div className="dash-stat-subtext">Lifestyle Counseling Needed</div>
        </div>
        <div className="dash-stat-card low-risk-border">
          <div className="dash-stat-label">Low Risk Patients</div>
          <div className="dash-stat-value" style={{ color: '#198754' }}>64</div>
          <div className="dash-stat-subtext">Routine Monitoring</div>
        </div>
      </section>

      {/* 4. High-Risk Alerts Section */}
      <section className="dash-alerts-card">
        <h2 className="dash-section-title dash-alerts-title">
          <span>🚨 High-Risk Priority Alerts</span>
          <span style={{ fontSize: '0.75rem', fontWeight: 'bold' }}>3 Action Needed</span>
        </h2>
        <div className="dash-alert-list">
          <div className="dash-alert-item">
            <div className="dash-alert-info">
              <span className="dash-alert-name">Patient P-1029 (Ramesh Kumar, 58y)</span>
              <span className="dash-alert-detail">High BP (165/105 mmHg) & Severe CVD Risk</span>
            </div>
            <span className="dash-badge dash-badge-high">High CVD & HTN Risk</span>
          </div>

          <div className="dash-alert-item">
            <div className="dash-alert-info">
              <span className="dash-alert-name">Patient P-1044 (Sunita Devi, 62y)</span>
              <span className="dash-alert-detail">Blood Glucose 240 mg/dL & Diabetes History</span>
            </div>
            <span className="dash-badge dash-badge-high">High Diabetes Risk</span>
          </div>

          <div className="dash-alert-item">
            <div className="dash-alert-info">
              <span className="dash-alert-name">Patient P-1081 (Anil Sharma, 51y)</span>
              <span className="dash-alert-detail">Tobacco User, BP 155/95 mmHg, High Chest Discomfort</span>
            </div>
            <span className="dash-badge dash-badge-high">High Multi-Disease Risk</span>
          </div>
        </div>
      </section>

      {/* 5. Risk Trends / Analytics Section */}
      <section className="dash-analytics-grid">
        <div className="dash-chart-card">
          <h2 className="dash-section-title">Risk Trends by Disease Type</h2>
          <div className="dash-chart-placeholder">
            <div className="dash-chart-bars">
              <div className="dash-chart-bar" style={{ height: '70%', backgroundColor: '#dc3545' }}></div>
              <div className="dash-chart-bar" style={{ height: '90%', backgroundColor: '#ffc107' }}></div>
              <div className="dash-chart-bar" style={{ height: '50%', backgroundColor: '#0d6efd' }}></div>
              <div className="dash-chart-bar" style={{ height: '65%', backgroundColor: '#198754' }}></div>
            </div>
            <span style={{ fontWeight: '600' }}>[ Chart Placeholder: Disease Breakdown ]</span>
            <span style={{ fontSize: '0.75rem' }}>Diabetes vs. HTN vs. CVD Distribution</span>
          </div>
        </div>

        <div className="dash-chart-card">
          <h2 className="dash-section-title">Community Health Screening Volume</h2>
          <div className="dash-chart-placeholder">
            <div style={{ fontSize: '2rem' }}>📈</div>
            <span style={{ fontWeight: '600' }}>[ Chart Placeholder: Monthly Trend ]</span>
            <span style={{ fontSize: '0.75rem' }}>Screening Volume & High Risk Trajectory</span>
          </div>
        </div>
      </section>

      {/* 6. Patient List Section */}
      <section className="dash-table-card">
        <h2 className="dash-section-title">
          <span>Patient Screening Records List</span>
          <span style={{ fontSize: '0.75rem', color: '#6c757d', fontWeight: 'normal' }}>
            [Static Placeholder Table]
          </span>
        </h2>
        <table className="dash-table">
          <thead>
            <tr>
              <th>Patient ID</th>
              <th>Age</th>
              <th>Diabetes Risk</th>
              <th>Hypertension Risk</th>
              <th>CVD Risk</th>
              <th>Overall Status</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>P-1029</strong></td>
              <td>58</td>
              <td><span className="dash-badge dash-badge-med">Medium</span></td>
              <td><span className="dash-badge dash-badge-high">High</span></td>
              <td><span className="dash-badge dash-badge-high">High</span></td>
              <td><span className="dash-badge dash-badge-high">Urgent Follow-up</span></td>
            </tr>
            <tr>
              <td><strong>P-1044</strong></td>
              <td>62</td>
              <td><span className="dash-badge dash-badge-high">High</span></td>
              <td><span className="dash-badge dash-badge-med">Medium</span></td>
              <td><span className="dash-badge dash-badge-med">Medium</span></td>
              <td><span className="dash-badge dash-badge-high">Urgent Follow-up</span></td>
            </tr>
            <tr>
              <td><strong>P-1052</strong></td>
              <td>42</td>
              <td><span className="dash-badge dash-badge-low">Low</span></td>
              <td><span className="dash-badge dash-badge-low">Low</span></td>
              <td><span className="dash-badge dash-badge-low">Low</span></td>
              <td><span className="dash-badge dash-badge-low">Normal</span></td>
            </tr>
            <tr>
              <td><strong>P-1067</strong></td>
              <td>49</td>
              <td><span className="dash-badge dash-badge-med">Medium</span></td>
              <td><span className="dash-badge dash-badge-high">High</span></td>
              <td><span className="dash-badge dash-badge-med">Medium</span></td>
              <td><span className="dash-badge dash-badge-med">Action Needed</span></td>
            </tr>
            <tr>
              <td><strong>P-1081</strong></td>
              <td>51</td>
              <td><span className="dash-badge dash-badge-high">High</span></td>
              <td><span className="dash-badge dash-badge-high">High</span></td>
              <td><span className="dash-badge dash-badge-high">High</span></td>
              <td><span className="dash-badge dash-badge-high">Urgent Follow-up</span></td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
};

export default Dashboard;
