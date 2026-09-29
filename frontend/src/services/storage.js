// Storage Service for Healthcare Screening PWA Offline Queue
const STORAGE_KEY = 'health_screening_offline_queue';

/**
 * Retrieves all offline patient screening records from localStorage.
 * @returns {Array} Array of offline patient screening objects
 */
export const getOfflinePatients = () => {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    return data ? JSON.parse(data) : [];
  } catch (error) {
    console.error('Error reading offline patients from localStorage:', error);
    return [];
  }
};

/**
 * Saves a new patient screening record to the offline queue in localStorage.
 * @param {Object} patientData Screening form fields
 * @returns {Object} The complete stored record with local metadata
 */
export const saveOfflinePatient = (patientData) => {
  try {
    const existing = getOfflinePatients();
    const localId = `off_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const patientId = patientData.patientId || `P-${Math.floor(100000 + Math.random() * 900000)}`;
    const submittedAt = new Date().toISOString();

    // Explicitly exclude any Aadhaar fields to guarantee privacy and compliance
    const { aadhaar, aadhaarNumber, rawAadhaar, maskedAadhaar, ...cleanData } = patientData;

    const record = {
      localId,
      patientId,
      syncStatus: 'pending',
      submittedAt,
      ...cleanData
    };

    const updated = [record, ...existing];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    console.log('Saved screening record to offline localStorage queue (Aadhaar excluded):', {
      localId: record.localId,
      patientId: record.patientId,
      patientName: record.patientName || 'N/A',
      submittedAt: record.submittedAt
    });
    return record;
  } catch (error) {
    console.error('Error saving patient to offline localStorage:', error);
    throw error;
  }
};

/**
 * Removes a specific offline patient record from localStorage by localId.
 * @param {string} localId Unique local identifier
 */
export const removeOfflinePatient = (localId) => {
  try {
    const existing = getOfflinePatients();
    const updated = existing.filter(item => item.localId !== localId);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (error) {
    console.error('Error removing offline patient record:', error);
  }
};

/**
 * Clears all offline patient records from localStorage.
 */
export const clearOfflinePatients = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error('Error clearing offline patient records:', error);
  }
};

export const storage = {
  getOfflinePatients,
  saveOfflinePatient,
  removeOfflinePatient,
  clearOfflinePatients
};

export default storage;
