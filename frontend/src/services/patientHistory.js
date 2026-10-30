/**
 * Patient History Service for ASHA Healthcare Screening PWA.
 * 
 * Manages longitudinal patient screening records linked by internal patientId.
 * 
 * IMPORTANT PRIVACY COMPLIANCE:
 * - NO Aadhaar numbers are stored in localStorage or history records.
 * - NO Aadhaar numbers are logged to browser console.
 * - Records are securely linked via internal patient identifiers (e.g., 'P-1001').
 */

const HISTORY_STORAGE_KEY = 'health_screening_patient_history';

/**
 * Initial mock screening history data for demonstration and testing.
 */
const INITIAL_MOCK_HISTORY = {
  'P-1001': [
    {
      visitId: 'v_1001_01',
      patientId: 'P-1001',
      patient_id: 'P-1001',
      patientName: 'Demo Patient',
      age: 45,
      gender: 'female',
      screeningDate: '2026-08-02T10:30:00.000Z',
      displayDate: '02 Aug 2026',
      height: 162,
      weight: 66,
      bmi: 25.15,
      waist_circumference: 80,
      waist: 80,
      systolic_bp: 135,
      sys_bp: 135,
      diastolic_bp: 85,
      dia_bp: 85,
      blood_glucose: 130,
      glucose: 130,
      smoking_history: 'never',
      alcohol_use: 'never',
      alcohol: 'never',
      physical_activity: 'moderate',
      activity: 'moderate',
      family_history_diabetes: 'yes',
      fam_diabetes: 'yes',
      family_history_hypertension: 'no',
      fam_hypertension: 'no',
      family_history_heart_disease: 'no',
      fam_cvd: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no',
      symptoms: ['fatigue'],
      notes: 'Initial community health screening. Borderline blood glucose observed.',
      riskResults: {
        diabetes: { riskLevel: 'Medium', probability: 62 },
        hypertension: { riskLevel: 'Medium', probability: 55 },
        cvd: { riskLevel: 'Low', probability: 28 }
      }
    },
    {
      visitId: 'v_1001_02',
      patientId: 'P-1001',
      patient_id: 'P-1001',
      patientName: 'Demo Patient',
      age: 45,
      gender: 'female',
      screeningDate: '2026-09-15T14:15:00.000Z',
      displayDate: '15 Sept 2026',
      height: 162,
      weight: 68,
      bmi: 25.91,
      waist_circumference: 82,
      waist: 82,
      systolic_bp: 142,
      sys_bp: 142,
      diastolic_bp: 90,
      dia_bp: 90,
      blood_glucose: 148,
      glucose: 148,
      smoking_history: 'never',
      alcohol_use: 'never',
      alcohol: 'never',
      physical_activity: 'moderate',
      activity: 'moderate',
      family_history_diabetes: 'yes',
      fam_diabetes: 'yes',
      family_history_hypertension: 'no',
      fam_hypertension: 'no',
      family_history_heart_disease: 'no',
      fam_cvd: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'yes',
      prev_cvd: 'no',
      on_bp_medication: 'yes',
      symptoms: ['dizziness_headache', 'fatigue'],
      notes: 'Follow-up visit. Elevated blood pressure and glucose noted. Referral advised.',
      riskResults: {
        diabetes: { riskLevel: 'High', probability: 78 },
        hypertension: { riskLevel: 'High', probability: 82 },
        cvd: { riskLevel: 'Medium', probability: 45 }
      }
    }
  ],
  'P-1044': [
    {
      visitId: 'v_1044_01',
      patientId: 'P-1044',
      patient_id: 'P-1044',
      patientName: 'Sunita Sharma',
      age: 52,
      gender: 'female',
      screeningDate: '2026-08-29T11:00:00.000Z',
      displayDate: '29 Aug 2026',
      height: 158,
      weight: 72,
      bmi: 28.84,
      waist_circumference: 88,
      waist: 88,
      systolic_bp: 138,
      sys_bp: 138,
      diastolic_bp: 88,
      dia_bp: 88,
      blood_glucose: 240,
      glucose: 240,
      smoking_history: 'never',
      alcohol_use: 'never',
      alcohol: 'never',
      physical_activity: 'low',
      activity: 'low',
      family_history_diabetes: 'yes',
      fam_diabetes: 'yes',
      family_history_hypertension: 'yes',
      fam_hypertension: 'yes',
      family_history_heart_disease: 'no',
      fam_cvd: 'no',
      prev_diabetes: 'yes',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no',
      symptoms: ['frequent_urination', 'fatigue'],
      notes: 'High blood glucose history.',
      riskResults: {
        diabetes: { riskLevel: 'High', probability: 91 },
        hypertension: { riskLevel: 'Medium', probability: 58 },
        cvd: { riskLevel: 'Medium', probability: 52 }
      }
    }
  ]
};

/**
 * Retrieves all patient history records from localStorage, seeding initial mock data if empty.
 * @returns {Object} Map of patientId to visit record arrays
 */
export const getAllPatientHistoryMap = () => {
  try {
    const stored = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!stored) {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(INITIAL_MOCK_HISTORY));
      return INITIAL_MOCK_HISTORY;
    }
    return JSON.parse(stored);
  } catch (err) {
    console.error('Error reading patient history from localStorage:', err);
    return INITIAL_MOCK_HISTORY;
  }
};

/**
 * Retrieves all previous screening visit records for a patient by internal patientId.
 * @param {string} patientId Internal patient ID (e.g. 'P-1001')
 * @returns {Array} Array of historical visit records sorted latest first
 */
export const getPatientHistory = (patientId) => {
  if (!patientId) return [];
  const map = getAllPatientHistoryMap();
  const history = map[patientId] || [];
  // Sort latest first based on screeningDate
  return [...history].sort((a, b) => new Date(b.screeningDate) - new Date(a.screeningDate));
};

/**
 * Appends a new screening visit record for a patient without overwriting previous visits.
 * @param {string} patientId Internal patient ID
 * @param {Object} formData Form data from intake
 * @param {Object} riskResults Evaluated risk results object
 * @returns {Object} The created visit record
 */
export const addPatientVisit = (patientId, formData, riskResults = null) => {
  try {
    const map = getAllPatientHistoryMap();
    const existingVisits = map[patientId] || [];

    // Ensure Aadhaar fields are strictly excluded
    const cleanForm = { ...formData };
    delete cleanForm.aadhaar;
    delete cleanForm.aadhaarNumber;
    delete cleanForm.rawAadhaar;
    delete cleanForm.maskedAadhaar;

    const screeningDate = new Date().toISOString();
    const displayDate = new Date().toLocaleDateString('en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });

    const newVisit = {
      visitId: `v_${patientId}_${Date.now()}`,
      patientId,
      screeningDate,
      displayDate,
      ...cleanForm,
      riskResults: riskResults || null
    };

    const updatedVisits = [...existingVisits, newVisit];
    map[patientId] = updatedVisits;

    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(map));
    console.log(`Saved new screening visit for patient ${patientId} to history (Aadhaar excluded). Total visits: ${updatedVisits.length}`);
    return newVisit;
  } catch (err) {
    console.error('Error adding patient visit to history:', err);
    throw err;
  }
};

/**
 * Links a local/candidate patient ID to a confirmed server patient ID,
 * ensuring longitudinal screening history is accessible from both identifiers.
 * @param {string} oldId Candidate local ID (e.g. 'P-1001')
 * @param {string} newId Confirmed server ID (e.g. 'P-5855')
 */
export const linkPatientId = (oldId, newId) => {
  if (!oldId || !newId || oldId === newId) return;
  try {
    const map = getAllPatientHistoryMap();
    if (map[oldId] && map[oldId].length > 0) {
      const existingNew = map[newId] || [];
      const seenVisitIds = new Set(existingNew.map(v => v.visitId));
      for (const v of map[oldId]) {
        if (!seenVisitIds.has(v.visitId)) {
          existingNew.push({ ...v, patientId: newId, patient_id: newId });
        }
      }
      map[newId] = existingNew;
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(map));
    }
  } catch (err) {
    console.warn('Error linking patient history IDs:', err);
  }
};

export default {
  getAllPatientHistoryMap,
  getPatientHistory,
  addPatientVisit,
  linkPatientId
};

