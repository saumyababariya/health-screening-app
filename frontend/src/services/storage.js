/**
 * Durable Offline Storage Service for ASHA Healthcare Screening PWA.
 * 
 * Powered by Dexie.js (IndexedDB abstraction) with fallback and automatic migration
 * from legacy localStorage queue.
 * 
 * PRIVACY & COMPLIANCE RULES:
 * - NEVER store raw Aadhaar numbers, masked Aadhaar, passwords, or JWT secrets in IndexedDB.
 * - Records are strictly linked using internal patient identifiers (e.g., 'P-1001').
 * - All screening payloads adhere to the canonical backend schema established in Week 7 Task 1.
 */

import { db } from './db.js';

export const LEGACY_STORAGE_KEY = 'health_screening_offline_queue';

/**
 * Strips sensitive identification/auth data and returns sanitized canonical payload.
 * @param {Object} data Raw input data
 * @returns {Object} Canonical backend-aligned screening payload
 */
export const sanitizeScreeningPayload = (data = {}) => {
  // Never generate fake P-XXXX random IDs for unresolved patients
  const patientId = data.patient_id || data.patientId || null;
  
  const parseNum = (val) => {
    if (val === '' || val === null || val === undefined) return null;
    const num = Number(val);
    return isNaN(num) ? null : num;
  };

  const parseAge = (val) => {
    if (val === '' || val === null || val === undefined) return null;
    const num = parseInt(val, 10);
    return isNaN(num) ? null : num;
  };

  // Convert symptoms array to comma-separated string for canonical backend schema
  let formattedSymptoms = null;
  if (Array.isArray(data.symptoms)) {
    formattedSymptoms = data.symptoms.length > 0 ? data.symptoms.join(', ') : null;
  } else if (typeof data.symptoms === 'string' && data.symptoms.trim() !== '') {
    formattedSymptoms = data.symptoms.trim();
  }

  const payload = {
    patient_id: patientId,
    client_transaction_id: data.client_transaction_id || data.local_transaction_id || data.localTransactionId || data.id || data.localId || null,
    age: parseAge(data.age),
    gender: data.gender || null,
    smoking_history: data.smoking_history || data.tobacco_usage_history || data.smoking || 'never',
    alcohol_use: data.alcohol_use || data.alcohol_usage_history || data.alcohol || 'never',
    physical_activity: data.physical_activity || data.activity || 'sedentary',
    tobacco_type: data.tobacco_type || null,
    tobacco_usage_history: data.tobacco_usage_history || data.smoking_history || data.smoking || null,
    tobacco_other_type: data.tobacco_other_type || null,
    alcohol_type: data.alcohol_type || null,
    alcohol_usage_history: data.alcohol_usage_history || data.alcohol_use || data.alcohol || null,
    alcohol_other_type: data.alcohol_other_type || null,
    waist_circumference: parseNum(data.waist_circumference ?? data.waist),
    systolic_bp: parseNum(data.systolic_bp ?? data.sys_bp),
    diastolic_bp: parseNum(data.diastolic_bp ?? data.dia_bp),
    blood_glucose: parseNum(data.blood_glucose ?? data.glucose),
    height: parseNum(data.height),
    weight: parseNum(data.weight),
    bmi: parseNum(data.bmi),
    family_history_diabetes: data.family_history_diabetes || data.fam_diabetes || 'no',
    family_history_hypertension: data.family_history_hypertension || data.fam_hypertension || 'no',
    family_history_heart_disease: data.family_history_heart_disease || data.fam_cvd || 'no',
    prev_diabetes: data.prev_diabetes || 'no',
    prev_hypertension: data.prev_hypertension || 'no',
    prev_cvd: data.prev_cvd || 'no',
    on_bp_medication: data.on_bp_medication || 'no',
    symptoms: formattedSymptoms,
    notes: data.notes || null
  };

  // Explicit safety block: Never allow sensitive identification or auth attributes
  const forbiddenKeys = [
    'aadhaar', 'aadhaar_number', 'aadhaarNumber', 'rawAadhaar', 'raw_aadhaar',
    'maskedAadhaar', 'masked_aadhaar', 'password', 'token', 'jwt',
    'access_token', 'refresh_token', 'secret', 'auth_header'
  ];
  for (const k of forbiddenKeys) {
    delete payload[k];
  }

  return payload;
};

/**
 * Builds a standardized queue record containing canonical payload, metadata,
 * and UI compatibility aliases.
 * @param {Object} data 
 * @param {string} [presetId] 
 * @returns {Object}
 */
export const buildQueueRecord = (data = {}, presetId = null) => {
  const payload = sanitizeScreeningPayload(data);
  const id = presetId || data.id || data.localId || `off_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const nowIso = data.created_at || data.submittedAt || new Date().toISOString();
  const queueStatus = data.queue_status || data.syncStatus || (payload.patient_id ? 'pending' : 'identity_unresolved');
  const retryCount = typeof data.retry_count === 'number' ? data.retry_count : 0;
  const lastError = data.last_error || null;
  const patientName = data.patientName || 'Patient';

  const transactionId = data.client_transaction_id || data.local_transaction_id || data.localTransactionId || id;
  payload.client_transaction_id = transactionId;

  return {
    // Primary storage fields
    id,
    client_transaction_id: transactionId,
    patient_id: payload.patient_id,
    server_patient_id: data.server_patient_id || data.serverPatientId || null,
    server_screening_id: data.server_screening_id || data.serverScreeningId || null,
    identity_reference: data.identity_reference || null,
    prediction: data.prediction || null,
    prediction_source: data.prediction_source || null,
    queue_status: queueStatus,
    identity_status: data.identity_status || (payload.patient_id ? 'resolved' : 'identity_unresolved'),
    unresolved_reason: data.unresolved_reason || null,
    created_at: nowIso,
    retry_count: retryCount,
    last_error: lastError,
    payload,

    // UI & Legacy Compatibility fields
    localId: id,
    patientId: payload.patient_id,
    patientName,
    submittedAt: nowIso,
    syncStatus: queueStatus,
    ...payload,
    // Aliases for dashboards
    sys_bp: payload.systolic_bp,
    dia_bp: payload.diastolic_bp,
    glucose: payload.blood_glucose,
    waist: payload.waist_circumference,
    smoking: payload.smoking_history,
    alcohol: payload.alcohol_use,
    activity: payload.physical_activity,
    tobacco_type: payload.tobacco_type,
    tobacco_usage_history: payload.tobacco_usage_history,
    tobacco_other_type: payload.tobacco_other_type,
    alcohol_type: payload.alcohol_type,
    alcohol_usage_history: payload.alcohol_usage_history,
    alcohol_other_type: payload.alcohol_other_type,
    fam_diabetes: payload.family_history_diabetes,
    fam_hypertension: payload.family_history_hypertension,
    fam_cvd: payload.family_history_heart_disease,
    prediction_eligible: payload.age ? payload.age >= 18 : true
  };
};

/**
 * Migrates existing localStorage queue records safely into IndexedDB.
 * - Prevents duplicates by checking existing IDs.
 * - Removes legacy record only AFTER confirming successful persistence in IndexedDB.
 * - Idempotent, repeatable, and recoverable across restarts.
 * @returns {Promise<{migrated: number, skipped: number}>}
 */
export const migrateFromLocalStorage = async () => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { migrated: 0, skipped: 0 };
    }

    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return { migrated: 0, skipped: 0 };

    let items;
    try {
      items = JSON.parse(raw);
    } catch (parseErr) {
      console.warn('Failed to parse legacy localStorage queue, skipping:', parseErr);
      return { migrated: 0, skipped: 0 };
    }

    if (!Array.isArray(items) || items.length === 0) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return { migrated: 0, skipped: 0 };
    }

    let migrated = 0;
    let skipped = 0;

    // Process one-by-one so crash recovery leaves unmigrated records intact in localStorage
    for (const legacyItem of [...items]) {
      const stableId = legacyItem.id || legacyItem.localId || `off_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      
      // Check for duplicate in IndexedDB
      const existing = await db.pending_screenings.get(stableId);
      if (existing) {
        skipped++;
      } else {
        const record = buildQueueRecord(legacyItem, stableId);
        await db.pending_screenings.add(record);
        
        // Confirm it was actually persisted
        const verified = await db.pending_screenings.get(stableId);
        if (!verified) {
          throw new Error(`Failed to verify IndexedDB persistence for record ${stableId}`);
        }
        migrated++;
      }

      // Safely remove migrated or duplicate item from legacy queue in localStorage
      try {
        const currentRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (currentRaw) {
          const currentItems = JSON.parse(currentRaw);
          const remaining = currentItems.filter(i => (i.id || i.localId) !== (legacyItem.id || legacyItem.localId));
          if (remaining.length > 0) {
            localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(remaining));
          } else {
            localStorage.removeItem(LEGACY_STORAGE_KEY);
          }
        }
      } catch (e) {
        console.warn('Warning during legacy localStorage queue cleanup:', e);
      }
    }

    return { migrated, skipped };
  } catch (error) {
    console.error('Error during localStorage to IndexedDB migration:', error);
    return { migrated: 0, skipped: 0, error };
  }
};

let migrationPromise = null;
/**
 * Ensures migration runs once automatically upon storage initialization.
 */
export const ensureMigration = async () => {
  if (!migrationPromise) {
    migrationPromise = migrateFromLocalStorage();
  }
  return migrationPromise;
};

/**
 * Enqueues a validated screening payload into IndexedDB.
 * @param {Object} screeningData Raw or partial screening form data
 * @returns {Promise<Object>} The stored queue record
 */
export const enqueueScreening = async (screeningData) => {
  await ensureMigration();
  const record = buildQueueRecord(screeningData);
  await db.pending_screenings.add(record);
  return record;
};

/**
 * Retrieves all pending screening submissions from IndexedDB.
 * Defaults to sorting newest first.
 * @returns {Promise<Array>} List of pending screening records
 */
export const getPendingScreenings = async () => {
  await ensureMigration();
  const records = await db.pending_screenings.toArray();
  // Sort descending by created_at
  return records.sort((a, b) => new Date(b.created_at || b.submittedAt) - new Date(a.created_at || a.submittedAt));
};

/**
 * Retrieves a single screening submission by its ID.
 * @param {string} id Unique client record ID
 * @returns {Promise<Object|null>}
 */
export const getScreeningById = async (id) => {
  await ensureMigration();
  return (await db.pending_screenings.get(id)) || null;
};

/**
 * Updates queue status and retry/error state for a given record.
 * @param {string} id Record identifier
 * @param {string} queueStatus 'pending' | 'syncing' | 'failed' | 'synced'
 * @param {string|null} [lastError=null] Error message if failed
 * @returns {Promise<Object>} Updated record
 */
export const updateScreeningStatus = async (id, queueStatus, lastError = null) => {
  await ensureMigration();
  const existing = await db.pending_screenings.get(id);
  if (!existing) {
    throw new Error(`Record with id ${id} not found in pending_screenings`);
  }

  const updates = {
    queue_status: queueStatus,
    syncStatus: queueStatus,
    last_error: lastError,
    updated_at: new Date().toISOString()
  };

  if (queueStatus === 'failed') {
    updates.retry_count = (existing.retry_count || 0) + 1;
  }

  await db.pending_screenings.update(id, updates);
  return { ...existing, ...updates };
};

/**
 * Updates arbitrary properties on a screening record in IndexedDB.
 * @param {string} id 
 * @param {Object} updates 
 * @returns {Promise<Object>}
 */
export const updateScreening = async (id, updates = {}) => {
  await ensureMigration();
  const existing = await db.pending_screenings.get(id);
  if (!existing) {
    throw new Error(`Record with id ${id} not found`);
  }
  const cleanUpdates = { ...updates };
  delete cleanUpdates.id; // Protect primary key
  delete cleanUpdates.aadhaar;
  delete cleanUpdates.rawAadhaar;

  await db.pending_screenings.update(id, cleanUpdates);
  return { ...existing, ...cleanUpdates };
};

/**
 * Returns the count of pending screenings.
 * @returns {Promise<number>}
 */
export const countPendingScreenings = async () => {
  await ensureMigration();
  return await db.pending_screenings.count();
};

/**
 * Counts records that still require synchronization:
 * Includes 'pending' and retryable 'failed' records.
 * Excludes records confirmed as 'synced'.
 * @returns {Promise<number>}
 */
export const countUnsyncedScreenings = async () => {
  await ensureMigration();
  const records = await db.pending_screenings.toArray();
  return records.filter(r => {
    const status = r.queue_status || r.syncStatus;
    return status !== 'synced';
  }).length;
};

/**
 * Returns breakdown of queue statistics by status, distinguishing automatically
 * synchronizable records from records blocked by missing identity, auth, or validation.
 * @returns {Promise<Object>}
 */
export const getQueueStats = async () => {
  await ensureMigration();
  const records = await db.pending_screenings.toArray();
  let pending = 0;
  let syncing = 0;
  let failed = 0;
  let synced = 0;
  let validationError = 0;
  let authError = 0;
  let identityUnresolved = 0;
  let blockedIdentity = 0;
  let resolvableIdentity = 0;
  const validationErrors = [];

  for (const r of records) {
    const s = r.queue_status || r.syncStatus;
    const hasRegistryRef = typeof r.identity_reference === 'string' && r.identity_reference.startsWith('reg_');
    if (s === 'synced') {
      synced++;
    } else if (s === 'syncing') {
      syncing++;
    } else if (s === 'failed') {
      failed++;
    } else if (s === 'validation_error') {
      validationError++;
      if (r.last_error && !validationErrors.includes(r.last_error)) {
        validationErrors.push(r.last_error);
      }
    } else if (s === 'auth_error') {
      authError++;
    } else if (s === 'identity_unresolved' || r.identity_status === 'identity_unresolved') {
      identityUnresolved++;
      if (hasRegistryRef) {
        resolvableIdentity++;
      } else {
        blockedIdentity++;
      }
    } else {
      pending++;
    }
  }

  const actionableCount = pending + syncing + failed + resolvableIdentity;

  return {
    total: records.length,
    unsynced: records.length - synced,
    pending,
    syncing,
    failed,
    synced,
    validationError,
    authError,
    identityUnresolved,
    blockedIdentity,
    resolvableIdentity,
    actionableCount,
    validationErrors
  };
};

/**
 * Returns non-sensitive metadata for queued records that lack an opaque identity_reference
 * and require manual Aadhaar re-entry for safe patient resolution.
 * @returns {Promise<Array>}
 */
export const getBlockedIdentityScreenings = async () => {
  await ensureMigration();
  const records = await db.pending_screenings.toArray();
  return records
    .filter((r) => {
      const s = r.queue_status || r.syncStatus;
      const hasRegistryRef = typeof r.identity_reference === 'string' && r.identity_reference.startsWith('reg_');
      return s !== 'synced' && (s === 'identity_unresolved' || r.identity_status === 'identity_unresolved') && !hasRegistryRef;
    })
    .sort((a, b) => new Date(b.created_at || b.submittedAt) - new Date(a.created_at || a.submittedAt))
    .map((r) => ({
      id: r.id,
      client_transaction_id: r.client_transaction_id || r.id,
      patientName: r.patientName || r.payload?.patientName || 'Patient',
      age: r.age ?? r.payload?.age ?? '',
      gender: r.gender || r.payload?.gender || '',
      created_at: r.created_at || r.submittedAt,
      queue_status: r.queue_status || r.syncStatus,
      identity_status: r.identity_status,
      retry_count: r.retry_count || 0,
      last_error: r.last_error || r.unresolved_reason || null
    }));
};

/**
 * Attaches a validated opaque identity_reference (reg_*) to an existing queued screening
 * while strictly preserving its original ID, client_transaction_id, measurements, and timestamps.
 * Never stores raw or masked Aadhaar numbers.
 * @param {string} id
 * @param {Object} params
 * @returns {Promise<Object>}
 */
export const attachIdentityReferenceToScreening = async (id, { identity_reference, patientName, age, gender } = {}) => {
  await ensureMigration();
  if (typeof identity_reference !== 'string' || !identity_reference.startsWith('reg_')) {
    throw new Error('Valid opaque identity_reference (reg_*) is required.');
  }
  const existing = await db.pending_screenings.get(id);
  if (!existing) {
    throw new Error(`Record with id ${id} not found in pending_screenings`);
  }

  const nextName = typeof patientName === 'string' && patientName.trim()
    ? patientName.trim()
    : (existing.patientName || 'Patient');
  const parsedAge = age !== '' && age !== null && age !== undefined && !Number.isNaN(Number(age))
    ? parseInt(age, 10)
    : existing.age;
  const nextGender = typeof gender === 'string' && gender.trim()
    ? gender.trim().toLowerCase()
    : existing.gender;

  const updates = {
    identity_reference,
    patientName: nextName,
    age: parsedAge,
    gender: nextGender,
    unresolved_reason: null,
    last_error: null,
    next_retry_at: null,
    updated_at: new Date().toISOString(),
    payload: {
      ...(existing.payload || {}),
      age: parsedAge,
      gender: nextGender,
      client_transaction_id: existing.client_transaction_id || existing.payload?.client_transaction_id || existing.id
    }
  };

  await db.pending_screenings.update(id, updates);
  return { ...existing, ...updates };
};

/**
 * Removes a screening record by ID from IndexedDB.
 * @param {string} id 
 * @returns {Promise<boolean>}
 */
export const removeScreening = async (id) => {
  await ensureMigration();
  await db.pending_screenings.delete(id);
  return true;
};

/**
 * Clears all pending screenings from IndexedDB.
 * @returns {Promise<boolean>}
 */
export const clearAllScreenings = async () => {
  await ensureMigration();
  await db.pending_screenings.clear();
  return true;
};

// Aliases for backward compatibility with existing components
export const saveOfflinePatient = enqueueScreening;
export const getOfflinePatients = getPendingScreenings;
export const removeOfflinePatient = removeScreening;
export const clearOfflinePatients = clearAllScreenings;

export const storage = {
  db,
  enqueueScreening,
  getPendingScreenings,
  getScreeningById,
  updateScreeningStatus,
  updateScreening,
  countPendingScreenings,
  countUnsyncedScreenings,
  getQueueStats,
  getBlockedIdentityScreenings,
  attachIdentityReferenceToScreening,
  removeScreening,
  clearAllScreenings,
  migrateFromLocalStorage,
  // Compatibility exports
  saveOfflinePatient,
  getOfflinePatients,
  removeOfflinePatient,
  clearOfflinePatients
};

export default storage;
