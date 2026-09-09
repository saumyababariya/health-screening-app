import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { 
  User, 
  Activity, 
  Scale, 
  HeartPulse, 
  History, 
  Stethoscope, 
  FileText, 
  ArrowLeft, 
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  CheckCircle2
} from 'lucide-react';
import { saveOfflinePatient } from '../services/storage';
import './ScreeningForm.css';

const ScreeningForm = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    age: '',
    gender: '',
    tobacco: '',
    alcohol: '',
    activity: '',
    height: '',
    weight: '',
    bmi: '',
    waist: '',
    sys_bp: '',
    dia_bp: '',
    glucose: '',
    fam_diabetes: '',
    fam_hypertension: '',
    fam_cvd: '',
    prev_diabetes: '',
    prev_hypertension: '',
    prev_cvd: '',
    symptoms: [],
    notes: ''
  });

  const [errors, setErrors] = useState({});
  const [submitStatus, setSubmitStatus] = useState(null); // 'success' | 'underage_referral' | 'error' | null
  const [submittedData, setSubmittedData] = useState(null);

  const calculateBmi = (h, w) => {
    const heightNum = Number(h);
    const weightNum = Number(w);
    if (!h || !w || isNaN(heightNum) || isNaN(weightNum) || heightNum <= 0 || weightNum <= 0) {
      return '';
    }
    const heightMeters = heightNum / 100;
    const bmiVal = weightNum / (heightMeters * heightMeters);
    return bmiVal.toFixed(2);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => {
      const nextData = { ...prev, [name]: value };
      if (name === 'height' || name === 'weight') {
        nextData.bmi = calculateBmi(nextData.height, nextData.weight);
      }
      return nextData;
    });
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: null }));
    }
  };

  const handleSymptomChange = (e) => {
    const { value, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      symptoms: checked 
        ? [...prev.symptoms, value]
        : prev.symptoms.filter(item => item !== value)
    }));
  };

  const validate = () => {
    const newErrors = {};

    // 1. Age
    if (!formData.age || formData.age.toString().trim() === '') {
      newErrors.age = 'Age is required.';
    } else {
      const ageNum = Number(formData.age);
      if (isNaN(ageNum) || ageNum <= 0 || ageNum > 120) {
        newErrors.age = 'Please enter a valid age.';
      }
    }

    // 2. Gender
    if (!formData.gender) {
      newErrors.gender = 'Please select an option.';
    }

    // 3. Tobacco Use
    if (!formData.tobacco) {
      newErrors.tobacco = 'Please select an option.';
    }

    // 4. Alcohol Use
    if (!formData.alcohol) {
      newErrors.alcohol = 'Please select an option.';
    }

    // 5. Physical Activity Level
    if (!formData.activity) {
      newErrors.activity = 'Please select an option.';
    }

    // 6. Height
    if (!formData.height || formData.height.toString().trim() === '') {
      newErrors.height = 'Height is required.';
    } else {
      const heightNum = Number(formData.height);
      if (isNaN(heightNum) || heightNum <= 0 || heightNum > 300) {
        newErrors.height = 'Please enter a valid height.';
      }
    }

    // 7. Weight
    if (!formData.weight || formData.weight.toString().trim() === '') {
      newErrors.weight = 'Weight is required.';
    } else {
      const weightNum = Number(formData.weight);
      if (isNaN(weightNum) || weightNum <= 0 || weightNum > 500) {
        newErrors.weight = 'Please enter a valid weight.';
      }
    }

    // 9. Waist Circumference
    if (!formData.waist || formData.waist.toString().trim() === '') {
      newErrors.waist = 'Waist circumference is required.';
    } else {
      const waistNum = Number(formData.waist);
      if (isNaN(waistNum) || waistNum <= 0 || waistNum > 250) {
        newErrors.waist = 'Please enter a valid waist circumference.';
      }
    }

    // 10. Systolic Blood Pressure
    if (!formData.sys_bp || formData.sys_bp.toString().trim() === '') {
      newErrors.sys_bp = 'Systolic BP is required.';
    } else {
      const sysNum = Number(formData.sys_bp);
      if (isNaN(sysNum) || sysNum <= 0 || sysNum > 300) {
        newErrors.sys_bp = 'Please enter a valid Systolic BP.';
      }
    }

    // 11. Diastolic Blood Pressure
    if (!formData.dia_bp || formData.dia_bp.toString().trim() === '') {
      newErrors.dia_bp = 'Diastolic BP is required.';
    } else {
      const diaNum = Number(formData.dia_bp);
      if (isNaN(diaNum) || diaNum <= 0 || diaNum > 200) {
        newErrors.dia_bp = 'Please enter a valid Diastolic BP.';
      }
    }

    // 12. Blood Glucose
    if (!formData.glucose || formData.glucose.toString().trim() === '') {
      newErrors.glucose = 'Blood glucose is required.';
    } else {
      const glucoseNum = Number(formData.glucose);
      if (isNaN(glucoseNum) || glucoseNum <= 0 || glucoseNum > 1000) {
        newErrors.glucose = 'Please enter a valid blood glucose level.';
      }
    }

    // 13. Family History
    if (!formData.fam_diabetes) {
      newErrors.fam_diabetes = 'Please select an option.';
    }
    if (!formData.fam_hypertension) {
      newErrors.fam_hypertension = 'Please select an option.';
    }
    if (!formData.fam_cvd) {
      newErrors.fam_cvd = 'Please select an option.';
    }

    // 14. Previous Diagnosis
    if (!formData.prev_diabetes) {
      newErrors.prev_diabetes = 'Please select an option.';
    }
    if (!formData.prev_hypertension) {
      newErrors.prev_hypertension = 'Please select an option.';
    }
    if (!formData.prev_cvd) {
      newErrors.prev_cvd = 'Please select an option.';
    }

    return newErrors;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setSubmitStatus('error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setErrors({});
      
      // Save record to offline localStorage queue
      const record = saveOfflinePatient(formData);
      setSubmittedData(record);

      const ageNum = Number(formData.age);
      if (ageNum < 18) {
        setSubmitStatus('underage_referral');
        console.log('Submitted Pediatric Data (Saved to Offline Queue & State):', record);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setSubmitStatus('success');
        console.log('Submitted Adult Intake Form Data (Saved to Offline Queue & Navigating):', record);
        navigate('/result', { state: { patientData: record } });
      }
    }
  };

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

      {/* Status Feedback Banners */}
      {submitStatus === 'error' && (
        <div className="intake-status-banner error">
          <span className="intake-status-icon"><AlertCircle size={20} /></span>
          <div>Validation errors found. Please complete all required fields correctly below.</div>
        </div>
      )}

      {submitStatus === 'success' && (
        <div className="intake-status-banner success">
          <span className="intake-status-icon"><CheckCircle2 size={20} /></span>
          <div>Form validation successful! Adult screening patient data is collected and recorded.</div>
        </div>
      )}

      {submitStatus === 'underage_referral' && (
        <div className="intake-referral-card animate-fade-in">
          <div className="intake-referral-header">
            <span className="intake-referral-icon">
              <AlertTriangle size={24} />
            </span>
            <div>
              <h3 className="intake-referral-title">Screening Outside Scope</h3>
              <p className="intake-referral-desc">
                This screening tool is intended for adults aged 18 and above.
              </p>
            </div>
          </div>
          <div className="intake-referral-body">
            <p className="intake-referral-text">
              <strong>Referral Instruction:</strong> Outside this tool's screening scope, please see a doctor/PHC for appropriate assessment.
            </p>
            <div className="intake-referral-badge">
              Pediatric Record Retained in State (Age: {formData.age})
            </div>
          </div>
        </div>
      )}


      <form onSubmit={handleSubmit} noValidate>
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
                value={formData.age}
                onChange={handleChange}
                className={`intake-input ${errors.age ? 'intake-input-error' : ''}`}
                placeholder="e.g., 45"
                min="0"
                max="120"
              />
              {errors.age && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.age}
                </span>
              )}
            </div>
            <div className="intake-field">
              <label className="intake-label">Gender</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.gender === 'male' ? 'selected' : ''} ${errors.gender ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="gender" value="male" checked={formData.gender === 'male'} onChange={handleChange} /> Male
                </label>
                <label className={`intake-option-pill ${formData.gender === 'female' ? 'selected' : ''} ${errors.gender ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="gender" value="female" checked={formData.gender === 'female'} onChange={handleChange} /> Female
                </label>
                <label className={`intake-option-pill ${formData.gender === 'other' ? 'selected' : ''} ${errors.gender ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="gender" value="other" checked={formData.gender === 'other'} onChange={handleChange} /> Other
                </label>
              </div>
              {errors.gender && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.gender}
                </span>
              )}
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
                <label className={`intake-option-pill ${formData.tobacco === 'never' ? 'selected' : ''} ${errors.tobacco ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="tobacco" value="never" checked={formData.tobacco === 'never'} onChange={handleChange} /> Never
                </label>
                <label className={`intake-option-pill ${formData.tobacco === 'occasional' ? 'selected' : ''} ${errors.tobacco ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="tobacco" value="occasional" checked={formData.tobacco === 'occasional'} onChange={handleChange} /> Occasional
                </label>
                <label className={`intake-option-pill ${formData.tobacco === 'regular' ? 'selected' : ''} ${errors.tobacco ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="tobacco" value="regular" checked={formData.tobacco === 'regular'} onChange={handleChange} /> Regular User
                </label>
              </div>
              {errors.tobacco && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.tobacco}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Alcohol Use</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.alcohol === 'never' ? 'selected' : ''} ${errors.alcohol ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="alcohol" value="never" checked={formData.alcohol === 'never'} onChange={handleChange} /> Never
                </label>
                <label className={`intake-option-pill ${formData.alcohol === 'occasional' ? 'selected' : ''} ${errors.alcohol ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="alcohol" value="occasional" checked={formData.alcohol === 'occasional'} onChange={handleChange} /> Occasional
                </label>
                <label className={`intake-option-pill ${formData.alcohol === 'regular' ? 'selected' : ''} ${errors.alcohol ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="alcohol" value="regular" checked={formData.alcohol === 'regular'} onChange={handleChange} /> Regular User
                </label>
              </div>
              {errors.alcohol && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.alcohol}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label" htmlFor="activity">
                Physical Activity Level
              </label>
              <select 
                id="activity" 
                name="activity" 
                value={formData.activity} 
                onChange={handleChange}
                className={`intake-select ${errors.activity ? 'intake-select-error' : ''}`}
              >
                <option value="">-- Select Activity Level --</option>
                <option value="low">Low (Sedentary / Minimal movement)</option>
                <option value="moderate">Moderate (Walking / Light labor)</option>
                <option value="high">High (Heavy physical work / Active exercise)</option>
              </select>
              {errors.activity && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.activity}
                </span>
              )}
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
                value={formData.height}
                onChange={handleChange}
                className={`intake-input ${errors.height ? 'intake-input-error' : ''}`}
                placeholder="e.g., 165"
              />
              {errors.height && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.height}
                </span>
              )}
            </div>
            <div className="intake-field">
              <label className="intake-label" htmlFor="weight">
                Weight <span className="intake-unit">(kg)</span>
              </label>
              <input
                type="number"
                id="weight"
                name="weight"
                value={formData.weight}
                onChange={handleChange}
                className={`intake-input ${errors.weight ? 'intake-input-error' : ''}`}
                placeholder="e.g., 68"
              />
              {errors.weight && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.weight}
                </span>
              )}
            </div>
            <div className="intake-field">
              <label className="intake-label" htmlFor="bmi">
                BMI <span className="intake-unit">(Auto-Calculated)</span>
              </label>
              <input
                type="text"
                id="bmi"
                name="bmi"
                value={formData.bmi}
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
                value={formData.waist}
                onChange={handleChange}
                className={`intake-input ${errors.waist ? 'intake-input-error' : ''}`}
                placeholder="e.g., 82"
              />
              {errors.waist && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.waist}
                </span>
              )}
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
                value={formData.sys_bp}
                onChange={handleChange}
                className={`intake-input ${errors.sys_bp ? 'intake-input-error' : ''}`}
                placeholder="e.g., 120"
              />
              {errors.sys_bp && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.sys_bp}
                </span>
              )}
            </div>
            <div className="intake-field">
              <label className="intake-label" htmlFor="dia_bp">
                Diastolic BP <span className="intake-unit">(mmHg)</span>
              </label>
              <input
                type="number"
                id="dia_bp"
                name="dia_bp"
                value={formData.dia_bp}
                onChange={handleChange}
                className={`intake-input ${errors.dia_bp ? 'intake-input-error' : ''}`}
                placeholder="e.g., 80"
              />
              {errors.dia_bp && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.dia_bp}
                </span>
              )}
            </div>
            <div className="intake-field" style={{ gridColumn: '1 / -1' }}>
              <label className="intake-label" htmlFor="glucose">
                Blood Glucose <span className="intake-unit">(mg/dL)</span>
              </label>
              <input
                type="number"
                id="glucose"
                name="glucose"
                value={formData.glucose}
                onChange={handleChange}
                className={`intake-input ${errors.glucose ? 'intake-input-error' : ''}`}
                placeholder="e.g., 110"
              />
              {errors.glucose && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.glucose}
                </span>
              )}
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
                <label className={`intake-option-pill ${formData.fam_diabetes === 'yes' ? 'selected' : ''} ${errors.fam_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="fam_diabetes" value="yes" checked={formData.fam_diabetes === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.fam_diabetes === 'no' ? 'selected' : ''} ${errors.fam_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="fam_diabetes" value="no" checked={formData.fam_diabetes === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.fam_diabetes && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.fam_diabetes}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Family History of Hypertension?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.fam_hypertension === 'yes' ? 'selected' : ''} ${errors.fam_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="fam_hypertension" value="yes" checked={formData.fam_hypertension === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.fam_hypertension === 'no' ? 'selected' : ''} ${errors.fam_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="fam_hypertension" value="no" checked={formData.fam_hypertension === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.fam_hypertension && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.fam_hypertension}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Family History of Heart Disease (CVD)?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.fam_cvd === 'yes' ? 'selected' : ''} ${errors.fam_cvd ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="fam_cvd" value="yes" checked={formData.fam_cvd === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.fam_cvd === 'no' ? 'selected' : ''} ${errors.fam_cvd ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="fam_cvd" value="no" checked={formData.fam_cvd === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.fam_cvd && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.fam_cvd}
                </span>
              )}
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
                <label className={`intake-option-pill ${formData.prev_diabetes === 'yes' ? 'selected' : ''} ${errors.prev_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_diabetes" value="yes" checked={formData.prev_diabetes === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.prev_diabetes === 'no' ? 'selected' : ''} ${errors.prev_diabetes ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_diabetes" value="no" checked={formData.prev_diabetes === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.prev_diabetes && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.prev_diabetes}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Previously diagnosed with Hypertension?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.prev_hypertension === 'yes' ? 'selected' : ''} ${errors.prev_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_hypertension" value="yes" checked={formData.prev_hypertension === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.prev_hypertension === 'no' ? 'selected' : ''} ${errors.prev_hypertension ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_hypertension" value="no" checked={formData.prev_hypertension === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.prev_hypertension && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.prev_hypertension}
                </span>
              )}
            </div>

            <div className="intake-field">
              <label className="intake-label">Previously diagnosed with Heart Disease?</label>
              <div className="intake-options-row">
                <label className={`intake-option-pill ${formData.prev_cvd === 'yes' ? 'selected' : ''} ${errors.prev_cvd ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_cvd" value="yes" checked={formData.prev_cvd === 'yes'} onChange={handleChange} /> Yes
                </label>
                <label className={`intake-option-pill ${formData.prev_cvd === 'no' ? 'selected' : ''} ${errors.prev_cvd ? 'intake-pill-error' : ''}`}>
                  <input type="radio" name="prev_cvd" value="no" checked={formData.prev_cvd === 'no'} onChange={handleChange} /> No
                </label>
              </div>
              {errors.prev_cvd && (
                <span className="intake-error-message">
                  <AlertCircle size={14} /> {errors.prev_cvd}
                </span>
              )}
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
              <label className="intake-label">Symptom Checklist <span className="intake-unit">(Optional)</span></label>
              <div className="intake-checkbox-list intake-checkbox-list-2">
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="frequent_urination" 
                    checked={formData.symptoms.includes('frequent_urination')} 
                    onChange={handleSymptomChange} 
                  /> Frequent Urination
                </label>
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="chest_discomfort" 
                    checked={formData.symptoms.includes('chest_discomfort')} 
                    onChange={handleSymptomChange} 
                  /> Chest Discomfort
                </label>
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="shortness_breath" 
                    checked={formData.symptoms.includes('shortness_breath')} 
                    onChange={handleSymptomChange} 
                  /> Shortness of Breath
                </label>
                <label className="intake-checkbox-item">
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="dizziness_headache" 
                    checked={formData.symptoms.includes('dizziness_headache')} 
                    onChange={handleSymptomChange} 
                  /> Dizziness / Headaches
                </label>
                <label className="intake-checkbox-item" style={{ gridColumn: '1 / -1' }}>
                  <input 
                    type="checkbox" 
                    name="symptoms" 
                    value="fatigue" 
                    checked={formData.symptoms.includes('fatigue')} 
                    onChange={handleSymptomChange} 
                  /> Fatigue
                </label>
              </div>
            </div>

            <div className="intake-field">
              <label className="intake-label" htmlFor="notes">
                Healthcare Worker Notes <span className="intake-unit">(Optional)</span>
              </label>
              <textarea
                id="notes"
                name="notes"
                rows={4}
                value={formData.notes}
                onChange={handleChange}
                className="intake-textarea"
                placeholder="Record any additional health observations, symptoms, or patient history details..."
              ></textarea>
            </div>
          </div>
        </section>

        {/* Primary Submit Button */}
        <button type="submit" className="intake-submit-btn">
          <span>Continue to Risk Assessment</span>
          <ArrowRight size={20} />
        </button>
      </form>
    </div>
  );
};

export default ScreeningForm;
