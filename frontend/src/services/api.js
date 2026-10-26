/**
 * API Service for FastAPI backend screening and authentication integration.
 * Aligned with Week 5 & Week 6 backend schemas and endpoints.
 */

export const API_BASE_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL)
  ? import.meta.env.VITE_API_URL
  : (typeof globalThis.process !== 'undefined' && globalThis.process.env?.VITE_API_URL)
    ? globalThis.process.env.VITE_API_URL
    : (typeof window !== 'undefined' && window.location?.hostname)
      ? `http://${window.location.hostname}:8000`
      : 'http://localhost:8000';

/**
 * Uploads a validated screening record to FastAPI POST /api/screenings.
 * @param {Object} payload Canonical ScreeningCreate payload
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object>} ScreeningResponse from backend
 */
export async function uploadScreening(payload, token = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/screenings`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });

  const contentType = response.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    data = { detail: await response.text() };
  }

  if (!response.ok) {
    const error = new Error(
      typeof data.detail === 'string'
        ? data.detail
        : (Array.isArray(data.detail) ? JSON.stringify(data.detail) : `HTTP ${response.status} Error`)
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

/**
 * Registers a patient on the backend: POST /api/patients.
 * @param {Object} payload { name, age, gender }
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object>} PatientResponse { patient_id, name, age, gender, created_at }
 */
export async function createPatient(payload, token = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/patients`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });

  const contentType = response.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    data = { detail: await response.text() };
  }

  if (!response.ok) {
    const error = new Error(
      typeof data.detail === 'string'
        ? data.detail
        : (Array.isArray(data.detail) ? JSON.stringify(data.detail) : `HTTP ${response.status} Error`)
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

/**
 * Retrieves a patient by patient_id: GET /api/patients/{patient_id}.
 * @param {string} patientId
 * @param {string} [token]
 * @returns {Promise<Object>} PatientResponse
 */
export async function getPatient(patientId, token = null) {
  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/patients/${encodeURIComponent(patientId)}`, {
    method: 'GET',
    headers
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.detail || `HTTP ${response.status} Error`);
    error.status = response.status;
    throw error;
  }

  return await response.json();
}

/**
 * Calls FastAPI POST /api/screenings/{screening_id}/predict.
 * Computes authoritative ML + rule-based risk assessments on the backend.
 * @param {string} screeningId Server screening identifier (e.g. 'S-1234')
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object>} Response with hypertension, diabetes, cvd cards and meta
 */
export async function predictScreening(screeningId, token = null) {
  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/screenings/${encodeURIComponent(screeningId)}/predict`, {
    method: 'POST',
    headers
  });

  const contentType = response.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    data = { detail: await response.text() };
  }

  if (!response.ok) {
    const error = new Error(
      typeof data.detail === 'string'
        ? data.detail
        : (typeof data.detail === 'object' ? JSON.stringify(data.detail) : `HTTP ${response.status} Error`)
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

export const api = {
  uploadScreening,
  createPatient,
  getPatient,
  predictScreening,
  API_BASE_URL
};

export default api;

