import React from 'react';
import { Link } from 'react-router-dom';
import './ScreeningForm.css';

const ScreeningForm = () => {
  return (
    <div className="wireframe-container">
      {/* Header */}
      <header className="wireframe-header">
        <div>
          <h1>ASHA Health Screening</h1>
          <span className="wireframe-badge">[Wireframe - Data Entry]</span>
        </div>
        <Link to="/" className="back-link">
          ← Back to Home
        </Link>
      </header>

      {/* Section 1: Patient Information */}
      <section className="wireframe-card">
        <h2 className="wireframe-card-title">1. Patient Information</h2>
        <div className="wireframe-grid wireframe-grid-2">
          <div className="field-group">
            <label className="field-label" htmlFor="age">Age (Years)</label>
            <input
              type="number"
              id="age"
              className="wireframe-input"
              placeholder="e.g., 45"
              readOnly
            />
          </div>
          <div className="field-group">
            <label className="field-label">Gender</label>
            <div className="options-group">
              <label className="wireframe-option-label">
                <input type="radio" name="gender" value="male" disabled /> Male
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="gender" value="female" disabled /> Female
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="gender" value="other" disabled /> Other
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Lifestyle Information */}
      <section className="wireframe-card">
        <h2 className="wireframe-card-title">2. Lifestyle Information</h2>
        <div className="wireframe-grid">
          <div className="field-group">
            <label className="field-label">Tobacco Use</label>
            <div className="options-group">
              <label className="wireframe-option-label">
                <input type="radio" name="tobacco" disabled /> Never
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="tobacco" disabled /> Occasional
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="tobacco" disabled /> Regular User
              </label>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Alcohol Use</label>
            <div className="options-group">
              <label className="wireframe-option-label">
                <input type="radio" name="alcohol" disabled /> Never
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="alcohol" disabled /> Occasional
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="alcohol" disabled /> Regular User
              </label>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="activity">Physical Activity Level</label>
            <select id="activity" className="wireframe-select" disabled>
              <option>-- Select Activity Level --</option>
              <option>Low (Sedentary / Minimal movement)</option>
              <option>Moderate (Walking / Light labor)</option>
              <option>High (Heavy physical work / Active exercise)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Section 3: Body Measurements */}
      <section className="wireframe-card">
        <h2 className="wireframe-card-title">3. Body Measurements</h2>
        <div className="wireframe-grid wireframe-grid-2">
          <div className="field-group">
            <label className="field-label" htmlFor="height">Height (cm)</label>
            <input
              type="number"
              id="height"
              className="wireframe-input"
              placeholder="e.g., 165"
              readOnly
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="weight">Weight (kg)</label>
            <input
              type="number"
              id="weight"
              className="wireframe-input"
              placeholder="e.g., 68"
              readOnly
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="bmi">BMI (kg/m²)</label>
            <input
              type="text"
              id="bmi"
              className="wireframe-input"
              placeholder="Auto-calculated (e.g., 24.9)"
              readOnly
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="waist">Waist Circumference (cm)</label>
            <input
              type="number"
              id="waist"
              className="wireframe-input"
              placeholder="e.g., 82"
              readOnly
            />
          </div>
        </div>
      </section>

      {/* Section 4: Vital Signs */}
      <section className="wireframe-card">
        <h2 className="wireframe-card-title">4. Vital Signs</h2>
        <div className="wireframe-grid wireframe-grid-2">
          <div className="field-group">
            <label className="field-label" htmlFor="sys_bp">Systolic BP (mmHg)</label>
            <input
              type="number"
              id="sys_bp"
              className="wireframe-input"
              placeholder="e.g., 120"
              readOnly
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="dia_bp">Diastolic BP (mmHg)</label>
            <input
              type="number"
              id="dia_bp"
              className="wireframe-input"
              placeholder="e.g., 80"
              readOnly
            />
          </div>
          <div className="field-group" style={{ gridColumn: '1 / -1' }}>
            <label className="field-label" htmlFor="glucose">Blood Glucose (mg/dL)</label>
            <input
              type="number"
              id="glucose"
              className="wireframe-input"
              placeholder="e.g., 110"
              readOnly
            />
          </div>
        </div>
      </section>

      {/* Section 5: Family History */}
      <section className="wireframe-card">
        <h2 className="wireframe-card-title">5. Family History</h2>
        <div className="checkbox-list">
          <label className="checkbox-item">
            <input type="checkbox" disabled /> Family history of Diabetes
          </label>
          <label className="checkbox-item">
            <input type="checkbox" disabled /> Family history of Hypertension
          </label>
          <label className="checkbox-item">
            <input type="checkbox" disabled /> Family history of Heart Disease (CVD)
          </label>
        </div>
      </section>

      {/* Section 6: Previous Diagnosis */}
      <section className="wireframe-card">
        <h2 className="wireframe-card-title">6. Previous Diagnosis</h2>
        <div className="wireframe-grid">
          <div className="field-group">
            <label className="field-label">Previously diagnosed with Diabetes?</label>
            <div className="options-group">
              <label className="wireframe-option-label">
                <input type="radio" name="prev_diabetes" disabled /> Yes
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="prev_diabetes" disabled /> No
              </label>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Previously diagnosed with Hypertension?</label>
            <div className="options-group">
              <label className="wireframe-option-label">
                <input type="radio" name="prev_hypertension" disabled /> Yes
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="prev_hypertension" disabled /> No
              </label>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Previously diagnosed with Heart Disease?</label>
            <div className="options-group">
              <label className="wireframe-option-label">
                <input type="radio" name="prev_heart" disabled /> Yes
              </label>
              <label className="wireframe-option-label">
                <input type="radio" name="prev_heart" disabled /> No
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Symptoms and Notes */}
      <section className="wireframe-card">
        <h2 className="wireframe-card-title">7. Symptoms and Notes</h2>
        <div className="wireframe-grid">
          <div className="field-group">
            <label className="field-label">Symptom Checklist</label>
            <div className="checkbox-list">
              <label className="checkbox-item">
                <input type="checkbox" disabled /> Frequent Urination / Excessive Thirst
              </label>
              <label className="checkbox-item">
                <input type="checkbox" disabled /> Chest Discomfort / Pain
              </label>
              <label className="checkbox-item">
                <input type="checkbox" disabled /> Shortness of Breath
              </label>
              <label className="checkbox-item">
                <input type="checkbox" disabled /> Dizziness / Severe Headaches
              </label>
              <label className="checkbox-item">
                <input type="checkbox" disabled /> Unexplained Fatigue
              </label>
            </div>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="notes">Free-text Notes</label>
            <textarea
              id="notes"
              rows={3}
              className="wireframe-textarea"
              placeholder="Add additional observations or worker comments..."
              readOnly
            ></textarea>
          </div>
        </div>
      </section>

      {/* Primary Submit Button */}
      <button type="button" className="wireframe-btn-submit">
        Continue to Screening
      </button>
    </div>
  );
};

export default ScreeningForm;
