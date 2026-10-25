import { Link, useLocation } from 'react-router-dom';
import { 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle, 
  ArrowLeft, 
  RotateCcw, 
  User, 
  Calendar,
  FileCheck
} from 'lucide-react';
import { getFakeRiskResults } from '../data/fakeRiskData';
import './ScreeningResult.css';

const ScreeningResult = () => {
  const location = useLocation();
  const patientData = location.state?.patientData;

  // Fake risk results JSON structured for Diabetes, Hypertension, and CVD
  const fakeRiskResults = getFakeRiskResults(patientData);

  const patientMeta = {
    patientId: patientData?.patient_id || patientData?.patientId || 'P-1001',
    age: patientData?.age || 58,
    gender: patientData?.gender ? patientData.gender.charAt(0).toUpperCase() + patientData.gender.slice(1) : "Male",
    date: patientData?.submittedAt || patientData?.timestamp 
      ? new Date(patientData.submittedAt || patientData.timestamp).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
      : "Today",
    overallStatus: "High Risk"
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
            <AlertTriangle size={16} /> Overall Status: {patientMeta.overallStatus}
          </span>
        </div>

        <div>
          <h1 className="intake-title">Screening Assessment Results</h1>
          <p className="intake-subtitle">
            Preliminary non-communicable disease risk evaluation for patient follow-up
          </p>

          <div className="result-patient-meta">
            <span><User size={16} /> <strong>Patient ID:</strong> {patientMeta.patientId}</span>
            <span><strong>Age / Gender:</strong> {patientMeta.age} Years ({patientMeta.gender})</span>
            <span><Calendar size={16} /> <strong>Screened On:</strong> {patientMeta.date}</span>
          </div>
        </div>
      </header>

      {/* Received Patient Screening Data Card */}
      {patientData && (
        <div className="patient-submitted-card animate-fade-in">
          <div className="patient-submitted-header">
            <FileCheck size={20} color="#10b981" />
            <h3 className="patient-submitted-title">Submitted Screening Data Received</h3>
          </div>
          <div className="patient-submitted-grid">
            <div><strong>Age / Gender:</strong> {patientData.age} Yrs ({patientData.gender})</div>
            <div><strong>Height / Weight:</strong> {patientData.height} cm / {patientData.weight} kg</div>
            <div><strong>Calculated BMI:</strong> {patientData.bmi || 'N/A'}</div>
            <div><strong>Blood Pressure:</strong> {patientData.systolic_bp ?? patientData.sys_bp}/{patientData.diastolic_bp ?? patientData.dia_bp} mmHg</div>
            <div><strong>Blood Glucose:</strong> {patientData.blood_glucose ?? patientData.glucose} mg/dL</div>
            <div><strong>Waist Size:</strong> {patientData.waist_circumference ?? patientData.waist} cm</div>
            <div><strong>Smoking / Alcohol:</strong> {patientData.smoking_history || patientData.tobacco} / {patientData.alcohol_use ?? patientData.alcohol}</div>
            <div><strong>Activity Level:</strong> {patientData.physical_activity ?? patientData.activity}</div>
            {(patientData.symptoms || (patientData.symptomsList && patientData.symptomsList.length > 0)) && (
              <div style={{ gridColumn: '1 / -1' }}>
                <strong>Symptoms:</strong> {Array.isArray(patientData.symptoms) ? patientData.symptoms.join(', ') : (patientData.symptoms || patientData.symptomsList?.join(', '))}
              </div>
            )}
            {patientData.notes && (
              <div style={{ gridColumn: '1 / -1' }}>
                <strong>Clinical Notes:</strong> {patientData.notes}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Disease Risk Cards (Diabetes, Hypertension, CVD) */}
      <div className="result-cards-grid">
        {/* 1. Diabetes Risk Card */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <span className="result-card-disease">{fakeRiskResults.diabetes.diseaseName}</span>
              {getRiskBadge(fakeRiskResults.diabetes.riskLevel)}
            </div>

            <div className="result-score-box">
              <div className="result-score-header">
                <span>Probability Score</span>
                <strong>{fakeRiskResults.diabetes.probability}%</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${fakeRiskResults.diabetes.probability}%`, 
                    backgroundColor: getBarColor(fakeRiskResults.diabetes.riskLevel) 
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Top Contributing Factors</div>
            <div className="result-factors-tags">
              {fakeRiskResults.diabetes.factors.map((f, i) => (
                <span key={i} className="factor-badge">{f}</span>
              ))}
            </div>
          </div>

          <div className="result-recommendation">
            <strong>ASHA Action:</strong> {fakeRiskResults.diabetes.recommendation}
          </div>
        </div>

        {/* 2. Hypertension Risk Card */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <span className="result-card-disease">{fakeRiskResults.hypertension.diseaseName}</span>
              {getRiskBadge(fakeRiskResults.hypertension.riskLevel)}
            </div>

            <div className="result-score-box">
              <div className="result-score-header">
                <span>Probability Score</span>
                <strong>{fakeRiskResults.hypertension.probability}%</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${fakeRiskResults.hypertension.probability}%`, 
                    backgroundColor: getBarColor(fakeRiskResults.hypertension.riskLevel) 
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Top Contributing Factors</div>
            <div className="result-factors-tags">
              {fakeRiskResults.hypertension.factors.map((f, i) => (
                <span key={i} className="factor-badge">{f}</span>
              ))}
            </div>
          </div>

          <div className="result-recommendation" style={{ borderLeftColor: '#ef4444' }}>
            <strong>ASHA Action:</strong> {fakeRiskResults.hypertension.recommendation}
          </div>
        </div>

        {/* 3. Cardiovascular Disease (CVD) Risk Card */}
        <div className="result-card">
          <div>
            <div className="result-card-top">
              <span className="result-card-disease">{fakeRiskResults.cvd.diseaseName}</span>
              {getRiskBadge(fakeRiskResults.cvd.riskLevel)}
            </div>

            <div className="result-score-box">
              <div className="result-score-header">
                <span>Probability Score</span>
                <strong>{fakeRiskResults.cvd.probability}%</strong>
              </div>
              <div className="result-score-bar-bg">
                <div 
                  className="result-score-bar-fill" 
                  style={{ 
                    width: `${fakeRiskResults.cvd.probability}%`, 
                    backgroundColor: getBarColor(fakeRiskResults.cvd.riskLevel) 
                  }}
                ></div>
              </div>
            </div>

            <div className="result-factors-title">Top Contributing Factors</div>
            <div className="result-factors-tags">
              {fakeRiskResults.cvd.factors.map((f, i) => (
                <span key={i} className="factor-badge">{f}</span>
              ))}
            </div>
          </div>

          <div className="result-recommendation" style={{ borderLeftColor: '#ef4444' }}>
            <strong>ASHA Action:</strong> {fakeRiskResults.cvd.recommendation}
          </div>
        </div>
      </div>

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

