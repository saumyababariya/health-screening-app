import React from 'react';
import { Link } from 'react-router-dom';
import { 
  User, 
  Activity, 
  Scale, 
  HeartPulse, 
  History, 
  Stethoscope, 
  FileText, 
  ArrowLeft, 
  ArrowRight 
} from 'lucide-react';
import './ScreeningForm.css';

const ScreeningForm = () => {
  return (
    <div className="intake-container animate-fade-in">
      {/* Header Area */}
      <header className="intake-header">
        <div className="intake-header-nav">
          <Link to="/" className="intake-back-btn">
            <ArrowLeft size={16} /> Back to Home
          </Link>
        </div>
        <div>
          <h1 className="intake-title">ASHA Patient Health Screening</h1>
          <p className="intake-subtitle">
            Enter patient physiological measurements and risk history for non-communicable disease assessment
          </p>
        </div>
      </header>

      {/* Form Progress Indicator Bar */}
      <div className="intake-progress-bar">
        <div className="progress-step active">
          <span className="progress-step-num">1</span> Patient Info
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">2</span> Lifestyle
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">3</span> Measurements
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">4</span> Vitals
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">5</span> Family
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">6</span> Diagnosis
        </div>
        <div className="progress-step active">
          <span className="progress-step-num">7</span> Symptoms
        </div>
      </div>

      {/* Section 1: Patient Information */}
      <section className="intake-card">
        <div className="intake-card-header">
          <span className="intake-card-icon"><User size={20} /></span>
          <h2 className="intake-card-title">1. Patient Information</h2>
        </div>
        <div className="intake-grid intake-grid-2">
          <div className="intake-field">
            <label className="intake-label" htmlFor="age">
              Age <span className="intake-unit">(Years)</span>
            </label>
            <input
              type="number"
              id="age"
              name="age"
              className="intake-input"
              placeholder="e.g., 45"
              min="0"
              max="120"
            />
          </div>
          <div className="intake-field">
            <label className="intake-label">Gender</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="gender" value="male" defaultChecked /> Male
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="gender" value="female" /> Female
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="gender" value="other" /> Other
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Lifestyle Information */}
      <section className="intake-card">
        <div className="intake-card-header">
          <span className="intake-card-icon"><Activity size={20} /></span>
          <h2 className="intake-card-title">2. Lifestyle Information</h2>
        </div>
        <div className="intake-grid">
          <div className="intake-field">
            <label className="intake-label">Tobacco Use</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="tobacco" value="never" defaultChecked /> Never
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="tobacco" value="occasional" /> Occasional
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="tobacco" value="regular" /> Regular User
              </label>
            </div>
          </div>

          <div className="intake-field">
            <label className="intake-label">Alcohol Use</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="alcohol" value="never" defaultChecked /> Never
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="alcohol" value="occasional" /> Occasional
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="alcohol" value="regular" /> Regular User
              </label>
            </div>
          </div>

          <div className="intake-field">
            <label className="intake-label" htmlFor="activity">
              Physical Activity Level
            </label>
            <select id="activity" name="activity" className="intake-select" defaultValue="moderate">
              <option value="">-- Select Activity Level --</option>
              <option value="low">Low (Sedentary / Minimal movement)</option>
              <option value="moderate">Moderate (Walking / Light labor)</option>
              <option value="high">High (Heavy physical work / Active exercise)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Section 3: Body Measurements */}
      <section className="intake-card">
        <div className="intake-card-header">
          <span className="intake-card-icon"><Scale size={20} /></span>
          <h2 className="intake-card-title">3. Body Measurements</h2>
        </div>
        <div className="intake-grid intake-grid-2">
          <div className="intake-field">
            <label className="intake-label" htmlFor="height">
              Height <span className="intake-unit">(cm)</span>
            </label>
            <input
              type="number"
              id="height"
              name="height"
              className="intake-input"
              placeholder="e.g., 165"
            />
          </div>
          <div className="intake-field">
            <label className="intake-label" htmlFor="weight">
              Weight <span className="intake-unit">(kg)</span>
            </label>
            <input
              type="number"
              id="weight"
              name="weight"
              className="intake-input"
              placeholder="e.g., 68"
            />
          </div>
          <div className="intake-field">
            <label className="intake-label" htmlFor="bmi">
              BMI <span className="intake-unit">(Auto-Calculated)</span>
            </label>
            <input
              type="text"
              id="bmi"
              name="bmi"
              className="intake-input intake-input-readonly"
              placeholder="Calculated during screening"
              readOnly
            />
          </div>
          <div className="intake-field">
            <label className="intake-label" htmlFor="waist">
              Waist Circumference <span className="intake-unit">(cm)</span>
            </label>
            <input
              type="number"
              id="waist"
              name="waist"
              className="intake-input"
              placeholder="e.g., 82"
            />
          </div>
        </div>
      </section>

      {/* Section 4: Vital Signs */}
      <section className="intake-card">
        <div className="intake-card-header">
          <span className="intake-card-icon"><HeartPulse size={20} /></span>
          <h2 className="intake-card-title">4. Vital Signs</h2>
        </div>
        <div className="intake-grid intake-grid-2">
          <div className="intake-field">
            <label className="intake-label" htmlFor="sys_bp">
              Systolic BP <span className="intake-unit">(mmHg)</span>
            </label>
            <input
              type="number"
              id="sys_bp"
              name="sys_bp"
              className="intake-input"
              placeholder="e.g., 120"
            />
          </div>
          <div className="intake-field">
            <label className="intake-label" htmlFor="dia_bp">
              Diastolic BP <span className="intake-unit">(mmHg)</span>
            </label>
            <input
              type="number"
              id="dia_bp"
              name="dia_bp"
              className="intake-input"
              placeholder="e.g., 80"
            />
          </div>
          <div className="intake-field" style={{ gridColumn: '1 / -1' }}>
            <label className="intake-label" htmlFor="glucose">
              Blood Glucose <span className="intake-unit">(mg/dL)</span>
            </label>
            <input
              type="number"
              id="glucose"
              name="glucose"
              className="intake-input"
              placeholder="e.g., 110"
            />
          </div>
        </div>
      </section>

      {/* Section 5: Family History */}
      <section className="intake-card">
        <div className="intake-card-header">
          <span className="intake-card-icon"><History size={20} /></span>
          <h2 className="intake-card-title">5. Family History</h2>
        </div>
        <div className="intake-grid">
          <div className="intake-field">
            <label className="intake-label">Family History of Diabetes?</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="fam_diabetes" value="yes" /> Yes
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="fam_diabetes" value="no" defaultChecked /> No
              </label>
            </div>
          </div>

          <div className="intake-field">
            <label className="intake-label">Family History of Hypertension?</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="fam_hypertension" value="yes" /> Yes
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="fam_hypertension" value="no" defaultChecked /> No
              </label>
            </div>
          </div>

          <div className="intake-field">
            <label className="intake-label">Family History of Heart Disease (CVD)?</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="fam_cvd" value="yes" /> Yes
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="fam_cvd" value="no" defaultChecked /> No
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Section 6: Previous Diagnosis */}
      <section className="intake-card">
        <div className="intake-card-header">
          <span className="intake-card-icon"><Stethoscope size={20} /></span>
          <h2 className="intake-card-title">6. Previous Diagnosis</h2>
        </div>
        <div className="intake-grid">
          <div className="intake-field">
            <label className="intake-label">Previously diagnosed with Diabetes?</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="prev_diabetes" value="yes" /> Yes
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="prev_diabetes" value="no" defaultChecked /> No
              </label>
            </div>
          </div>

          <div className="intake-field">
            <label className="intake-label">Previously diagnosed with Hypertension?</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="prev_hypertension" value="yes" /> Yes
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="prev_hypertension" value="no" defaultChecked /> No
              </label>
            </div>
          </div>

          <div className="intake-field">
            <label className="intake-label">Previously diagnosed with Heart Disease?</label>
            <div className="intake-options-row">
              <label className="intake-option-pill">
                <input type="radio" name="prev_cvd" value="yes" /> Yes
              </label>
              <label className="intake-option-pill">
                <input type="radio" name="prev_cvd" value="no" defaultChecked /> No
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Symptoms and Notes */}
      <section className="intake-card">
        <div className="intake-card-header">
          <span className="intake-card-icon"><FileText size={20} /></span>
          <h2 className="intake-card-title">7. Symptoms & Clinical Notes</h2>
        </div>
        <div className="intake-grid">
          <div className="intake-field">
            <label className="intake-label">Symptom Checklist</label>
            <div className="intake-checkbox-list intake-checkbox-list-2">
              <label className="intake-checkbox-item">
                <input type="checkbox" name="symptoms" value="frequent_urination" /> Frequent Urination
              </label>
              <label className="intake-checkbox-item">
                <input type="checkbox" name="symptoms" value="chest_discomfort" /> Chest Discomfort
              </label>
              <label className="intake-checkbox-item">
                <input type="checkbox" name="symptoms" value="shortness_breath" /> Shortness of Breath
              </label>
              <label className="intake-checkbox-item">
                <input type="checkbox" name="symptoms" value="dizziness_headache" /> Dizziness / Headaches
              </label>
              <label className="intake-checkbox-item" style={{ gridColumn: '1 / -1' }}>
                <input type="checkbox" name="symptoms" value="fatigue" /> Fatigue
              </label>
            </div>
          </div>

          <div className="intake-field">
            <label className="intake-label" htmlFor="notes">
              Healthcare Worker Notes
            </label>
            <textarea
              id="notes"
              name="notes"
              rows={4}
              className="intake-textarea"
              placeholder="Record any additional health observations, symptoms, or patient history details..."
            ></textarea>
          </div>
        </div>
      </section>

      {/* Primary Submit Button */}
      <button type="button" className="intake-submit-btn">
        <span>Continue to Risk Assessment</span>
        <ArrowRight size={20} />
      </button>
    </div>
  );
};

export default ScreeningForm;
