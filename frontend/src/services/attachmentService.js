/**
 * Attachment & Multimodal API Service for ASHA HealthScreen PWA.
 * Conforms strictly to API_CONTRACT.md.
 * 
 * Handles:
 * - Voice audio extraction (POST /api/extract/audio)
 * - Patient attachment upload (POST /api/patients/{patient_id}/attachments)
 * - Patient attachment listing (GET /api/patients/{patient_id}/attachments)
 * - Authenticated attachment download / streaming (GET /api/attachments/{attachment_id})
 */
import { API_BASE_URL } from './api.js';
import { getAuthToken } from './auth.js';

export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_AUDIO_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_AUDIO_MIMES = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg'
];
export const SUPPORTED_AUDIO_MIMES = ALLOWED_AUDIO_MIMES;

export const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/png'
];

export const ALLOWED_DOC_MIMES = [
  'application/pdf'
];

export const ALLOWED_ATTACHMENT_TYPES = [
  ...ALLOWED_IMAGE_MIMES,
  ...ALLOWED_DOC_MIMES
];

/**
 * Chooses the most suitable supported audio recording MIME type in the current environment.
 * @returns {string}
 */
export function pickSupportedAudioMime() {
  const isBrowserMediaRecorder = typeof window !== 'undefined' && window.MediaRecorder
    ? window.MediaRecorder
    : typeof globalThis !== 'undefined' && globalThis.MediaRecorder
      ? globalThis.MediaRecorder
      : null;

  if (!isBrowserMediaRecorder) {
    return 'audio/webm;codecs=opus';
  }
  const candidateTypes = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/wav'
  ];
  for (const t of candidateTypes) {
    if (isBrowserMediaRecorder.isTypeSupported && isBrowserMediaRecorder.isTypeSupported(t)) {
      return t;
    }
  }
  return 'audio/webm;codecs=opus';
}

/**
 * Formats bytes into a human-readable size string (e.g. "245 KB", "3.2 MB").
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (bytes === 0 || !bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

/**
 * Parses structured API error details according to API_CONTRACT.md:
 * { detail: { code: string, message: string } }
 * @param {Response} response
 * @param {Object} data
 * @returns {Error}
 */
function createApiError(response, data) {
  let code = 'unknown_error';
  let message = `HTTP ${response.status} Error`;

  if (data?.detail) {
    if (typeof data.detail === 'object' && !Array.isArray(data.detail)) {
      code = data.detail.code || code;
      message = data.detail.message || message;
    } else if (typeof data.detail === 'string') {
      message = data.detail;
    } else if (Array.isArray(data.detail)) {
      message = data.detail.map(d => d.msg || JSON.stringify(d)).join('; ');
    }
  }

  const err = new Error(message);
  err.status = response.status;
  err.code = code;
  err.data = data;
  return err;
}

/**
 * Extracts structured CBAC screening fields from recorded audio.
 * Endpoint: POST /api/extract/audio
 * 
 * @param {Blob|File} audioBlob - Audio recording binary
 * @param {string} [language='en'] - 'en' | 'hi' | 'gu'
 * @param {string} [patientId=null] - Optional existing patient ID
 * @returns {Promise<{transcript_or_text: string, fields: Object, missing_fields: string[], warnings: string[], attachment_id: number|null}>}
 */
export async function extractAudioFromVoice(audioBlob, language = 'en', patientId = null) {
  if (!audioBlob) {
    const err = new Error('Audio recording file is required.');
    err.code = 'missing_file';
    throw err;
  }

  if (audioBlob.size === 0) {
    const err = new Error('Audio recording is empty.');
    err.code = 'empty_file';
    throw err;
  }

  if (audioBlob.size > MAX_AUDIO_SIZE_BYTES) {
    const err = new Error('Audio file exceeds maximum size of 10 MB.');
    err.code = 'file_too_large';
    throw err;
  }

  const token = getAuthToken();
  const formData = new FormData();

  // Pick suitable filename extension based on blob type
  let filename = 'voice_consultation.wav';
  if (audioBlob.type?.includes('webm')) filename = 'voice_consultation.webm';
  else if (audioBlob.type?.includes('mp4') || audioBlob.type?.includes('m4a')) filename = 'voice_consultation.mp4';
  else if (audioBlob.type?.includes('ogg')) filename = 'voice_consultation.ogg';
  else if (audioBlob.type?.includes('mpeg') || audioBlob.type?.includes('mp3')) filename = 'voice_consultation.mp3';

  formData.append('file', audioBlob, filename);
  if (language) {
    formData.append('language', language);
  }
  if (patientId) {
    formData.append('patient_id', patientId);
  }

  const headers = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  // IMPORTANT: Do NOT set Content-Type header manually for FormData to let browser set boundary

  const response = await fetch(`${API_BASE_URL}/api/extract/audio`, {
    method: 'POST',
    headers,
    body: formData
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : { detail: await response.text() };

  if (!response.ok) {
    throw createApiError(response, data);
  }

  return data;
}

/**
 * Uploads an image or document (PDF) attachment for a patient.
 * Endpoint: POST /api/patients/{patient_id}/attachments
 * 
 * @param {string} patientId - Target patient identifier (e.g. 'P-1001')
 * @param {File|Blob} file - Binary file to attach
 * @param {'image'|'document'|'voice'} kind - Category of attachment
 * @param {string} [note=null] - Optional clinical note
 * @returns {Promise<Object>} Attachment metadata
 */
export async function uploadPatientAttachment(patientId, file, kindOrNote = 'image', optionalNote = null) {
  if (!patientId) {
    throw new Error('Patient ID is required to upload an attachment.');
  }

  if (!file) {
    const err = new Error('File is required to upload an attachment.');
    err.code = 'missing_file';
    throw err;
  }

  if (file.size === 0) {
    const err = new Error('File is empty.');
    err.code = 'empty_file';
    throw err;
  }

  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    const err = new Error('File exceeds maximum allowed size of 10 MB.');
    err.code = 'file_too_large';
    throw err;
  }

  let kind = 'image';
  let note = null;

  if (kindOrNote === 'image' || kindOrNote === 'document' || kindOrNote === 'voice') {
    kind = kindOrNote;
    note = optionalNote;
  } else if (typeof kindOrNote === 'string') {
    note = kindOrNote;
    const type = (file.type || '').toLowerCase();
    if (type.includes('pdf') || file.name?.toLowerCase().endsWith('.pdf')) {
      kind = 'document';
    } else if (type.startsWith('audio/') || /\.(webm|mp4|wav|ogg|mp3)$/i.test(file.name || '')) {
      kind = 'voice';
    } else {
      kind = 'image';
    }
  }

  // Validate allowed MIME type if type is set on the file
  const allowedAll = [...ALLOWED_ATTACHMENT_TYPES, ...ALLOWED_AUDIO_MIMES];
  const mimeType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (mimeType && !allowedAll.includes(mimeType)) {
    const err = new Error(`Unsupported file type: ${file.type}. Allowed types: JPEG, PNG, PDF, and audio recordings.`);
    err.code = 'invalid_mime_type';
    throw err;
  }

  const token = getAuthToken();
  const formData = new FormData();

  let filename = file.name;
  if (!filename) {
    let ext = '.wav';
    const type = (file.type || '').toLowerCase();
    if (type.includes('webm')) ext = '.webm';
    else if (type.includes('mp4') || type.includes('m4a')) ext = '.mp4';
    else if (type.includes('ogg')) ext = '.ogg';
    else if (type.includes('mpeg') || type.includes('mp3')) ext = '.mp3';
    else if (type.includes('jpeg') || type.includes('jpg')) ext = '.jpg';
    else if (type.includes('png')) ext = '.png';
    else if (type.includes('pdf')) ext = '.pdf';
    else if (kind === 'voice') ext = '.webm';
    filename = `${kind}_${Date.now()}${ext}`;
  }

  formData.append('file', file, filename);
  formData.append('kind', kind);
  if (note && note.trim()) {
    formData.append('note', note.trim());
  }

  const headers = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/patients/${encodeURIComponent(patientId)}/attachments`, {
    method: 'POST',
    headers,
    body: formData
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : { detail: await response.text() };

  if (!response.ok) {
    throw createApiError(response, data);
  }

  return data;
}

/**
 * Retrieves the list of attachments for a patient, ordered latest first.
 * Endpoint: GET /api/patients/{patient_id}/attachments
 * 
 * @param {string} patientId
 * @returns {Promise<Array<Object>>}
 */
export async function getPatientAttachments(patientId) {
  if (!patientId) return [];

  const token = getAuthToken();
  const headers = { 'Accept': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/patients/${encodeURIComponent(patientId)}/attachments`, {
    method: 'GET',
    headers
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : { detail: await response.text() };

  if (!response.ok) {
    throw createApiError(response, data);
  }

  return Array.isArray(data) ? data : [];
}

/**
 * Fetches the binary content of an attachment using authenticated GET /api/attachments/{id}.
 * Returns a Blob suitable for URL.createObjectURL().
 * 
 * @param {number} attachmentId
 * @returns {Promise<{blob: Blob, mimeType: string, filename: string}>}
 */
export async function getAttachmentBlob(attachmentId) {
  const token = getAuthToken();
  const headers = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/attachments/${attachmentId}`, {
    method: 'GET',
    headers
  });

  if (!response.ok) {
    let data;
    try {
      data = await response.json();
    } catch {
      data = { detail: await response.text() };
    }
    throw createApiError(response, data);
  }

  const mimeType = response.headers.get('content-type') || 'application/octet-stream';

  // Extract filename from Content-Disposition header if present
  let filename = `attachment_${attachmentId}`;
  const disposition = response.headers.get('content-disposition');
  if (disposition) {
    const match = disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
    if (match && match[1]) {
      filename = match[1].replace(/['"]/g, '');
    }
  }

  const blob = await response.blob();
  return { blob, mimeType, filename };
}

/**
 * Deletes an attachment by ID (uploader or supervisor only).
 * Endpoint: DELETE /api/attachments/{attachment_id}
 * 
 * @param {number} attachmentId
 * @returns {Promise<{message: string, id: number}>}
 */
export async function deleteAttachment(attachmentId) {
  const token = getAuthToken();
  const headers = { 'Accept': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}/api/attachments/${attachmentId}`, {
    method: 'DELETE',
    headers
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : { detail: await response.text() };

  if (!response.ok) {
    throw createApiError(response, data);
  }

  return data;
}

export default {
  MAX_ATTACHMENT_SIZE_BYTES,
  ALLOWED_AUDIO_MIMES,
  ALLOWED_IMAGE_MIMES,
  ALLOWED_DOC_MIMES,
  formatBytes,
  extractAudioFromVoice,
  uploadPatientAttachment,
  getPatientAttachments,
  getAttachmentBlob,
  deleteAttachment
};

