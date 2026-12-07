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
 * Resolves a patient identity idempotently on the backend: POST /api/patients/resolve.
 * Uses an opaque mockRegistryRef without transmitting Aadhaar numbers or derived values.
 * @param {Object} payload { identity_reference, name, age, gender }
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object>} PatientResponse { patient_id, name, age, gender, created_at }
 */
export async function resolvePatient(payload, token = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/patients/resolve`, {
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
 * Read-only lookup of an existing patient by opaque identity_reference:
 * GET /api/patients/lookup?identity_reference=...
 * Returns PatientResponse if found, or null on HTTP 404 without creating a patient.
 * @param {string} identityReference Opaque reg_* reference
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object|null>}
 */
export async function lookupPatientByReference(identityReference, token = null) {
  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const query = new URLSearchParams({ identity_reference: identityReference }).toString();
  const response = await fetch(`${API_BASE_URL}/api/patients/lookup?${query}`, {
    method: 'GET',
    headers
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(typeof data.detail === 'string' ? data.detail : `HTTP ${response.status} Error`);
    error.status = response.status;
    throw error;
  }

  return await response.json();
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
 * Retrieves paginated patients: GET /api/patients.
 * Accessible to ASHA workers and supervisors.
 * Supports pagination (page or skip, limit) and substring search (q).
 * @param {Object} [params] Query parameters: { page, skip, limit, q }
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<{items: Array, total: number, page: number, limit: number, total_pages: number}>}
 */
export async function getPatients(params = {}, token = null) {
  const {
    page = 1,
    skip = 0,
    limit = 20,
    q = ''
  } = params;

  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const queryParams = new URLSearchParams({
    limit: String(limit)
  });

  if (params.page !== undefined && params.page !== null) {
    queryParams.set('page', String(page));
  } else {
    queryParams.set('skip', String(skip));
  }

  if (q && String(q).trim() !== '') {
    queryParams.set('q', String(q).trim());
  }

  const response = await fetch(`${API_BASE_URL}/api/patients?${queryParams.toString()}`, {
    method: 'GET',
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

/**
 * Retrieves the authentic ASHA dashboard overview: GET /api/patients/overview.
 * Contains genuine SQLite metrics, recent patients, and high-risk attention patients.
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<{total_patients: number, screened_today: number, high_risk_count: number, recent_patients: Array, attention_required: Array}>}
 */
export async function getAshaOverview(token = null) {
  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/patients/overview`, {
    method: 'GET',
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

/**
 * Retrieves a patient's complete longitudinal screening history: GET /api/patients/{patient_id}/history.
 * @param {string} patientId
 * @param {string} [token]
 * @returns {Promise<Object>} PatientHistoryResponse with screenings array
 */
export async function getPatientHistory(patientId, token = null) {
  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/patients/${encodeURIComponent(patientId)}/history`, {
    method: 'GET',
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

/**
 * Retrieves the supervisor dashboard overview: GET /api/dashboard/overview.
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object>} DashboardOverview
 */
export async function getDashboardOverview(token = null) {
  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/dashboard/overview`, {
    method: 'GET',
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

/**
 * Retrieves paginated patients prioritized by risk: GET /api/dashboard/patients.
 * Supports optional filters: risk_level, disease, disease_risk, date_preset, date_from, date_to, q.
 * @param {Object} [params] Query parameters: { skip, limit, risk_level, disease, disease_risk, date_preset, date_from, date_to, q }
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object>} PatientPriorityListResponse { total, skip, limit, patients }
 */
export async function getDashboardPatients(params = {}, token = null) {
  const {
    skip = 0,
    limit = 20,
    risk_level,
    disease,
    disease_risk,
    date_preset,
    date_from,
    date_to,
    q
  } = params;

  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const queryParams = new URLSearchParams({
    skip: String(skip),
    limit: String(limit)
  });

  if (risk_level && typeof risk_level === 'string') {
    const trimmed = risk_level.trim();
    if (trimmed !== '' && trimmed !== 'All' && trimmed !== 'All Risks') {
      queryParams.set('risk_level', trimmed);
    }
  }

  if (disease && typeof disease === 'string') {
    const trimmed = disease.trim();
    if (trimmed !== '' && trimmed !== 'All') {
      queryParams.set('disease', trimmed);
    }
  }

  if (disease_risk && typeof disease_risk === 'string') {
    const trimmed = disease_risk.trim();
    if (trimmed !== '' && trimmed !== 'All') {
      queryParams.set('disease_risk', trimmed);
    }
  }

  if (date_preset && typeof date_preset === 'string') {
    const trimmed = date_preset.trim();
    if (trimmed !== '' && trimmed !== 'All') {
      queryParams.set('date_preset', trimmed);
    }
  }

  if (date_from !== null && date_from !== undefined) {
    const formattedFrom = date_from instanceof Date ? date_from.toISOString() : String(date_from).trim();
    if (formattedFrom !== '') {
      queryParams.set('date_from', formattedFrom);
    }
  }

  if (date_to !== null && date_to !== undefined) {
    const formattedTo = date_to instanceof Date ? date_to.toISOString() : String(date_to).trim();
    if (formattedTo !== '') {
      queryParams.set('date_to', formattedTo);
    }
  }

  if (q !== null && q !== undefined) {
    const trimmedQ = String(q).trim();
    if (trimmedQ !== '') {
      queryParams.set('q', trimmedQ);
    }
  }

  const query = queryParams.toString();

  const response = await fetch(`${API_BASE_URL}/api/dashboard/patients?${query}`, {
    method: 'GET',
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

/**
 * Retrieves the screening explanation and SHAP factors: GET /api/screenings/{screening_id}/explanation.
 * @param {string} screeningId Unique screening ID
 * @param {number} [limit=10] Maximum feature contributions per disease
 * @param {string} [token] Bearer JWT authentication token
 * @returns {Promise<Object>} ScreeningExplanationResponse
 */
export async function getScreeningExplanation(screeningId, limit = 10, token = null) {
  const headers = {
    'Accept': 'application/json'
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const query = new URLSearchParams({
    limit: String(limit)
  }).toString();

  const response = await fetch(`${API_BASE_URL}/api/screenings/${encodeURIComponent(screeningId)}/explanation?${query}`, {
    method: 'GET',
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
  resolvePatient,
  getPatient,
  getPatients,
  getPatientHistory,
  getAshaOverview,
  predictScreening,
  getDashboardOverview,
  getDashboardPatients,
  getScreeningExplanation,
  API_BASE_URL
};

export default api;

