import React from 'react';
import { Link } from 'react-router-dom';
import { 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle, 
  ArrowLeft, 
  RotateCcw, 
  LayoutDashboard, 
  User, 
  Calendar 
} from 'lucide-react';
import './ScreeningResult.css';

const ScreeningResult = () => {
  // Sample patient screening result data matching the agreed schema
  const sampleResult = {
    patientId: "P-1029",
    age: 58,
    gender: "Male",
    date: "Sep 02, 2026",
    overallStatus: "High Risk",
    diabetes: {
      riskLevel: "Medium",
      probability: 62,
      factors: ["High BMI (27.4)", "Family History of Diabetes"],
      recommendation: "Advise dietary modifications, reduce refined sugar intake, and schedule follow-up fasting glucose test in 30 days."
    },
    hypertension: {
      riskLevel: "High",
      probability: 85,
      factors: ["High Systolic BP (165 mmHg)", "High Diastolic BP (105 mmHg)", "Dizziness Symptoms"],
      recommendation: "Urgent referral to Community Health Center doctor for anti-hypertensive clinical evaluation and salt reduction counseling."
    },
    cvd: {
      riskLevel: "High",
      probability: 78,
      factors: ["Severe BP", "Regular Tobacco Smoking", "Age > 55"],
      recommendation: "Immediate referral for cardiovascular triage, cessation counseling for tobacco, and ECG monitoring at primary health center."
    }
  };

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

  return (
    <div className="result-container animate-fade-in">
      {/* Header Banner */}
      <header className="result-header">
        <div className="result-header-top">
          <Link to="/screening" className="intake-back-btn">
            <ArrowLeft size={16} /> New Screening
          </Link>
          <span className="badge-risk badge-high" style={{ fontSize: '0.85rem', padding: '6px 14px' }}>
            <AlertTriangle size={16} /> Overall Status: {sampleResult.overallStatus}
          </span>
        </div>

        <div>
          <h1 className="intake-title">Screening Assessment Results</h1>
          <p className="intake-subtitle">
            Preliminary non-communicable disease risk evaluation for patient follow-up
          </p>

          <div className="result-patient-meta">
            <span><User size={16} /> <strong>Patient ID:</strong> {sampleResult.patientId}</span>
            <span><strong>Age / Gender:</strong> {sampleResult.age} Years ({sampleResult.gender})</span>
            <span><Calendar size={16} /> <strong>Screened On:</strong> {sampleResult.date}</span>
          </div>
        </div>
      </header>

      {/* Disease Risk Cards */}
      <div className="result-cards-grid">
        {/* Diabetes Card */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <span className="result-card-disease">Diabetes Risk</span>
              {getRiskBadge(sampleResult.diabetes.riskLevel)}
            </div>

            <div className="result-score-box">
              <div className="result-score-header">
                <span>Probability Score</span>
                <strong>{sampleResult.diabetes.probability}%</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${sampleResult.diabetes.probability}%`, 
                    backgroundColor: getBarColor(sampleResult.diabetes.riskLevel) 
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Contributing Factors</div>
            <div className="result-factors-tags">
              {sampleResult.diabetes.factors.map((f, i) => (
                <span key={i} className="factor-badge">{f}</span>
              ))}
            </div>
          </div>

          <div className="result-recommendation">
            <strong>ASHA Action:</strong> {sampleResult.diabetes.recommendation}
          </div>
        </div>

        {/* Hypertension Card */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <span className="result-card-disease">Hypertension Risk</span>
              {getRiskBadge(sampleResult.hypertension.riskLevel)}
            </div>

            <div className="result-score-box">
              <div className="result-score-header">
                <span>Probability Score</span>
                <strong>{sampleResult.hypertension.probability}%</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${sampleResult.hypertension.probability}%`, 
                    backgroundColor: getBarColor(sampleResult.hypertension.riskLevel) 
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Contributing Factors</div>
            <div className="result-factors-tags">
              {sampleResult.hypertension.factors.map((f, i) => (
                <span key={i} className="factor-badge">{f}</span>
              ))}
            </div>
          </div>

          <div className="result-recommendation" style={{ borderLeftColor: '#ef4444' }}>
            <strong>ASHA Action:</strong> {sampleResult.hypertension.recommendation}
          </div>
        </div>

        {/* Cardiovascular Disease Card */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <span className="result-card-disease">Cardiovascular (CVD) Risk</span>
              {getRiskBadge(sampleResult.cvd.riskLevel)}
            </div>

            <div className="result-score-box">
              <div className="result-score-header">
                <span>Probability Score</span>
                <strong>{sampleResult.cvd.probability}%</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${sampleResult.cvd.probability}%`, 
                    backgroundColor: getBarColor(sampleResult.cvd.riskLevel) 
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Contributing Factors</div>
            <div className="result-factors-tags">
              {sampleResult.cvd.factors.map((f, i) => (
                <span key={i} className="factor-badge">{f}</span>
              ))}
            </div>
          </div>

          <div className="result-recommendation" style={{ borderLeftColor: '#ef4444' }}>
            <strong>ASHA Action:</strong> {sampleResult.cvd.recommendation}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="result-actions">
        <Link to="/screening" className="btn-action-primary">
          <RotateCcw size={18} /> Perform Another Screening
        </Link>
        <Link to="/dashboard" className="btn-action-secondary">
          <LayoutDashboard size={18} /> View Supervisor Dashboard
        </Link>
      </div>
    </div>
  );
};

export default ScreeningResult;
