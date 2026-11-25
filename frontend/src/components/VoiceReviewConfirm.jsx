import { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  ArrowRight,
  FileText,
  Languages,
  Edit3,
  Info,
  ShieldCheck
} from 'lucide-react';
import './VoiceReviewConfirm.css';

const LANGUAGE_LABELS = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  gu: 'Gujarati (ગુજરાતી)'
};

/**
 * Voice Review & Confirm Interface
 * Dedicated screen presenting extracted consultation transcript and CBAC fields.
 * ASHA worker reviews, edits, and explicitly confirms the values before prefilling the form.
 */
const VoiceReviewConfirm = ({
  extractionData,
  language = 'en',
  onReRecord,
  onConfirmAndProceed,
  patientId = null
}) => {
  const { transcript_or_text = '', fields = {}, missing_fields = [], warnings = [], attachment_id = null } = extractionData || {};

  // Form state for reviewed/editable extracted fields
  // Never fill missing values with zero or false: keep null/empty
  const [editableFields, setEditableFields] = useState(() => {
    return {
      age: fields.age ?? '',
      gender: fields.gender ? fields.gender.toLowerCase() : '',
      smoking_history: fields.smoking_history ? fields.smoking_history.toLowerCase() : '',
      alcohol_use: fields.alcohol_use ? fields.alcohol_use.toLowerCase() : '',
      physical_activity: fields.physical_activity ? fields.physical_activity.toLowerCase() : '',
      waist_circumference: fields.waist_circumference ?? '',
      systolic_bp: fields.systolic_bp ?? '',
      diastolic_bp: fields.diastolic_bp ?? '',
      blood_glucose: fields.blood_glucose ?? '',
      height: fields.height ?? '',
      weight: fields.weight ?? '',
      bmi: fields.bmi ?? '',
      family_history_diabetes: fields.family_history_diabetes ? fields.family_history_diabetes.toLowerCase() : '',
      family_history_hypertension: fields.family_history_hypertension ? fields.family_history_hypertension.toLowerCase() : '',
      family_history_heart_disease: fields.family_history_heart_disease ? fields.family_history_heart_disease.toLowerCase() : '',
      prev_diabetes: fields.prev_diabetes ? fields.prev_diabetes.toLowerCase() : '',
      prev_hypertension: fields.prev_hypertension ? fields.prev_hypertension.toLowerCase() : '',
      prev_cvd: fields.prev_cvd ? fields.prev_cvd.toLowerCase() : '',
      on_bp_medication: fields.on_bp_medication ? fields.on_bp_medication.toLowerCase() : '',
      symptoms: fields.symptoms ?? '',
      notes: fields.notes ?? ''
    };
  });

  const [validationErrors, setValidationErrors] = useState({});

  const handleFieldChange = (key, value) => {
    setEditableFields(prev => {
      const updated = { ...prev, [key]: value };
      // Auto-compute BMI if height and weight are provided
      if (key === 'height' || key === 'weight') {
        const h = Number(key === 'height' ? value : updated.height);
        const w = Number(key === 'weight' ? value : updated.weight);
        if (h > 0 && w > 0) {
          const hm = h / 100;
          updated.bmi = (w / (hm * hm)).toFixed(2);
        }
      }
      return updated;
    });

    if (validationErrors[key]) {
      setValidationErrors(prev => ({ ...prev, [key]: null }));
    }
  };

  const validateConfirmation = () => {
    const errs = {};
    if (editableFields.age !== '' && editableFields.age !== null) {
      const ageNum = Number(editableFields.age);
      if (isNaN(ageNum) || ageNum < 1 || ageNum > 120) {
        errs.age = 'Age must be between 1 and 120 years.';
      }
    }
    if (editableFields.systolic_bp && editableFields.diastolic_bp) {
      const sys = Number(editableFields.systolic_bp);
      const dia = Number(editableFields.diastolic_bp);
      if (!isNaN(sys) && !isNaN(dia) && dia >= sys) {
        errs.diastolic_bp = 'Diastolic BP must be less than Systolic BP.';
      }
    }
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleConfirm = () => {
    if (!validateConfirmation()) return;

    // Convert reviewed editable fields into canonical prefill object
    // Map smoking_history -> tobacco_usage_history and alcohol_use -> alcohol_usage_history
    const prefillData = {
      ...editableFields,
      patient_id: patientId || '',
      tobacco_usage_history: editableFields.smoking_history || '',
      alcohol_usage_history: editableFields.alcohol_use || '',
      // Map symptoms string to array if comma-separated
      symptoms: editableFields.symptoms
        ? (Array.isArray(editableFields.symptoms) ? editableFields.symptoms : editableFields.symptoms.split(',').map(s => s.trim()).filter(Boolean))
        : [],
      voice_attachment_id: attachment_id,
      voice_transcript: transcript_or_text,
      voice_language: language
    };

    if (onConfirmAndProceed) {
      onConfirmAndProceed(prefillData);
    }
  };

  return (
    <div className="voice-review-container animate-fade-in">
      <header className="voice-review-header">
        <div className="review-title-group">
          <div className="review-badge-pill">
            <Edit3 size={16} />
            <span>Voice Extraction Review</span>
          </div>
          <h2 className="review-title">Review & Confirm Extracted Consultation</h2>
          <p className="review-subtitle">
            Verify the information extracted by speech-to-text. As an ASHA worker, you must confirm these values before submitting.
          </p>
        </div>

        <div className="review-meta-group">
          <div className="meta-item">
            <Languages size={15} />
            <span>Language: <strong>{LANGUAGE_LABELS[language] || language}</strong></span>
          </div>
          {attachment_id && (
            <div className="meta-item meta-attachment">
              <CheckCircle2 size={15} />
              <span>Audio Stored: <strong>#{attachment_id}</strong></span>
            </div>
          )}
        </div>
      </header>

      {/* Extracted Consultation Transcript */}
      <section className="transcript-card">
        <div className="transcript-card-header">
          <FileText size={18} className="transcript-icon" />
          <h3 className="transcript-title">Spoken Consultation Transcript</h3>
        </div>
        <div className="transcript-body">
          <p className="transcript-text">
            {transcript_or_text ? `"${transcript_or_text}"` : 'No transcript text available.'}
          </p>
        </div>
      </section>

      {/* Backend Warnings (if any) */}
      {warnings && warnings.length > 0 && (
        <div className="review-warnings-box" role="status">
          <div className="warnings-header">
            <AlertTriangle size={18} className="warning-icon" />
            <span>Consultation Intake Notes ({warnings.length})</span>
          </div>
          <ul className="warnings-list">
            {warnings.map((warn, i) => (
              <li key={i}>{warn}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Missing Fields Summary */}
      {missing_fields && missing_fields.length > 0 && (
        <div className="missing-fields-card">
          <div className="missing-header">
            <Info size={16} />
            <span>Unmentioned Fields ({missing_fields.length}):</span>
          </div>
          <p className="missing-desc">
            The following fields were not mentioned in the audio recording and remain blank. You can fill them below or later in the form.
          </p>
          <div className="missing-tags-wrap">
            {missing_fields.map((fieldKey) => (
              <span key={fieldKey} className="missing-tag">
                {fieldKey.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Editable Extracted Fields Grid */}
      <section className="extracted-fields-section">
        <h3 className="section-title">
          <span>Extracted Clinical & Lifestyle Values</span>
          <span className="section-note">Edit any incorrect or missing values</span>
        </h3>

        <div className="review-fields-grid">
          {/* Age */}
          <div className="review-field-item">
            <label htmlFor="rev-age" className="review-label">Age (Years)</label>
            <input
              id="rev-age"
              type="number"
              min="1"
              max="120"
              value={editableFields.age}
              onChange={(e) => handleFieldChange('age', e.target.value)}
              placeholder="e.g. 52"
              className={`review-input ${validationErrors.age ? 'input-error' : ''}`}
            />
            {validationErrors.age && <span className="field-error-text">{validationErrors.age}</span>}
          </div>

          {/* Gender */}
          <div className="review-field-item">
            <label htmlFor="rev-gender" className="review-label">Gender</label>
            <select
              id="rev-gender"
              value={editableFields.gender}
              onChange={(e) => handleFieldChange('gender', e.target.value)}
              className="review-select"
            >
              <option value="">-- Unspecified --</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
            </select>
          </div>

          {/* Systolic BP */}
          <div className="review-field-item">
            <label htmlFor="rev-sys" className="review-label">Systolic BP (mmHg)</label>
            <input
              id="rev-sys"
              type="number"
              value={editableFields.systolic_bp}
              onChange={(e) => handleFieldChange('systolic_bp', e.target.value)}
              placeholder="e.g. 138"
              className="review-input"
            />
          </div>

          {/* Diastolic BP */}
          <div className="review-field-item">
            <label htmlFor="rev-dia" className="review-label">Diastolic BP (mmHg)</label>
            <input
              id="rev-dia"
              type="number"
              value={editableFields.diastolic_bp}
              onChange={(e) => handleFieldChange('diastolic_bp', e.target.value)}
              placeholder="e.g. 88"
              className={`review-input ${validationErrors.diastolic_bp ? 'input-error' : ''}`}
            />
            {validationErrors.diastolic_bp && <span className="field-error-text">{validationErrors.diastolic_bp}</span>}
          </div>

          {/* Blood Glucose */}
          <div className="review-field-item">
            <label htmlFor="rev-glucose" className="review-label">Blood Glucose (RBS mg/dL)</label>
            <input
              id="rev-glucose"
              type="number"
              value={editableFields.blood_glucose}
              onChange={(e) => handleFieldChange('blood_glucose', e.target.value)}
              placeholder="e.g. 126"
              className="review-input"
            />
          </div>

          {/* Waist Circumference */}
          <div className="review-field-item">
            <label htmlFor="rev-waist" className="review-label">Waist Size (cm)</label>
            <input
              id="rev-waist"
              type="number"
              value={editableFields.waist_circumference}
              onChange={(e) => handleFieldChange('waist_circumference', e.target.value)}
              placeholder="e.g. 82"
              className="review-input"
            />
          </div>

          {/* Height */}
          <div className="review-field-item">
            <label htmlFor="rev-height" className="review-label">Height (cm)</label>
            <input
              id="rev-height"
              type="number"
              value={editableFields.height}
              onChange={(e) => handleFieldChange('height', e.target.value)}
              placeholder="e.g. 160"
              className="review-input"
            />
          </div>

          {/* Weight */}
          <div className="review-field-item">
            <label htmlFor="rev-weight" className="review-label">Weight (kg)</label>
            <input
              id="rev-weight"
              type="number"
              value={editableFields.weight}
              onChange={(e) => handleFieldChange('weight', e.target.value)}
              placeholder="e.g. 65"
              className="review-input"
            />
          </div>

          {/* Tobacco Use History */}
          <div className="review-field-item">
            <label htmlFor="rev-smoking" className="review-label">Tobacco Use History</label>
            <select
              id="rev-smoking"
              value={editableFields.smoking_history}
              onChange={(e) => handleFieldChange('smoking_history', e.target.value)}
              className="review-select"
            >
              <option value="">-- Unspecified --</option>
              <option value="never">Never</option>
              <option value="former">Former</option>
              <option value="current">Current</option>
              <option value="no_info">No Info</option>
            </select>
          </div>

          {/* Alcohol Use */}
          <div className="review-field-item">
            <label htmlFor="rev-alcohol" className="review-label">Alcohol Use</label>
            <select
              id="rev-alcohol"
              value={editableFields.alcohol_use}
              onChange={(e) => handleFieldChange('alcohol_use', e.target.value)}
              className="review-select"
            >
              <option value="">-- Unspecified --</option>
              <option value="never">Never</option>
              <option value="occasional">Occasional / Former</option>
              <option value="regular">Regular / Current</option>
              <option value="no_info">No Info</option>
            </select>
          </div>

          {/* Physical Activity */}
          <div className="review-field-item">
            <label htmlFor="rev-activity" className="review-label">Physical Activity</label>
            <select
              id="rev-activity"
              value={editableFields.physical_activity}
              onChange={(e) => handleFieldChange('physical_activity', e.target.value)}
              className="review-select"
            >
              <option value="">-- Unspecified --</option>
              <option value="low">Low (Sedentary)</option>
              <option value="moderate">Moderate</option>
              <option value="high">High (Active)</option>
            </select>
          </div>

          {/* On BP Medication */}
          <div className="review-field-item">
            <label htmlFor="rev-bpmeds" className="review-label">On Blood Pressure Meds</label>
            <select
              id="rev-bpmeds"
              value={editableFields.on_bp_medication}
              onChange={(e) => handleFieldChange('on_bp_medication', e.target.value)}
              className="review-select"
            >
              <option value="">-- Unspecified --</option>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </div>
        </div>

        {/* Symptoms Free Text */}
        <div className="review-full-width-field" style={{ marginTop: '1rem' }}>
          <label htmlFor="rev-symptoms" className="review-label">Reported Symptoms</label>
          <input
            id="rev-symptoms"
            type="text"
            value={editableFields.symptoms}
            onChange={(e) => handleFieldChange('symptoms', e.target.value)}
            placeholder="e.g. Mild breathlessness when climbing stairs"
            className="review-input"
          />
        </div>
      </section>

      {/* Safety Notice */}
      <div className="review-notice-box">
        <ShieldCheck size={18} className="notice-icon" />
        <span>
          <strong>Clinical Verification Rule:</strong> AI voice extraction is an intake aid only. Values must be verified by the healthcare worker before clinical screening.
        </span>
      </div>

      {/* Action Buttons */}
      <div className="review-actions-bar">
        <button
          type="button"
          onClick={onReRecord}
          className="btn-review-back"
        >
          <RotateCcw size={16} /> Re-record Audio
        </button>

        <button
          type="button"
          onClick={handleConfirm}
          className="btn-review-confirm"
        >
          <span>Confirm & Fill Screening Form</span>
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  );
};

export default VoiceReviewConfirm;

