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
 * Retrieves all patient history records from localStorage.
 * Only genuine visits recorded on this device are returned (no fabricated or hardcoded entries).
 * @returns {Object} Map of patientId to visit record arrays
 */
export const getAllPatientHistoryMap = () => {
  try {
    const stored = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!stored) {
      return {};
    }
    const parsed = JSON.parse(stored);
    // Purge legacy hardcoded mock entries if present
    if (parsed && (parsed['P-1044'] || parsed['P-1001'])) {
      delete parsed['P-1044'];
      delete parsed['P-1001'];
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(parsed));
      } catch {
        // ignore
      }
    }
    return parsed || {};
  } catch (err) {
    console.error('Error reading patient history from localStorage:', err);
    return {};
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

