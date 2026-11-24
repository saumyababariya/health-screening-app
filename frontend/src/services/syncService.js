/**
 * Screening Synchronization Service for ASHA Healthcare Screening PWA.
 * 
 * Manages foreground uploading of offline IndexedDB screening records to FastAPI POST /api/screenings.
 * 
 * CORE PRINCIPLES & PRIVACY RULES:
 * - Never persist JWT tokens, credentials, or Aadhaar values in queued records.
 * - Tokens are acquired dynamically at request time via getAuthToken().
 * - Bounded exponential backoff avoids infinite tight retry loops.
 * - HTTP 400/422 validation errors and 401/403 authorization failures are non-retryable
 *   and securely preserved for inspection.
 * - Network errors and 5xx server errors are marked retryable with backoff.
 * - In-flight record locking prevents duplicate simultaneous submissions.
 */

import {
  getPendingScreenings,
  updateScreening,
  sanitizeScreeningPayload
} from './storage.js';
import { uploadScreening, createPatient, getPatient, predictScreening } from './api.js';
import { getCurrentUser, getAuthToken, isAuthenticated } from './auth.js';
import { linkPatientId } from './patientHistory.js';

// Configuration
export const SYNC_CONFIG = {
  BASE_DELAY_MS: 1500,
  MAX_DELAY_MS: 60000,
  MAX_RETRIES: 5
};

export const PATIENT_MAP_STORAGE_KEY = 'health_screening_patient_id_map';

export function getStoredPatientIdMap() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PATIENT_MAP_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return new Map(Object.entries(parsed));
        }
      }
    }
  } catch (err) {
    console.warn('[SyncService] Failed to load stored patient ID map:', err);
  }
  return new Map();
}

export function saveStoredPatientIdMap(map) {
  try {
    if (typeof localStorage !== 'undefined' && map) {
      const obj = Object.fromEntries(map);
      localStorage.setItem(PATIENT_MAP_STORAGE_KEY, JSON.stringify(obj));
    }
  } catch (err) {
    console.warn('[SyncService] Failed to persist patient ID map:', err);
  }
}

// Internal synchronization state
let isSyncRunning = false;
const inFlightIds = new Set();
let onlineListener = null;
let isInitialized = false;
let pendingSyncOptions = null;

// Observers / Listeners for UI state updates
const subscribers = new Set();

/**
 * Notifies registered observers of sync status updates.
 * @param {Object} event { type, payload }
 */
function notifySubscribers(event) {
  for (const sub of subscribers) {
    try {
      sub(event);
    } catch (e) {
      console.error('[SyncService] Subscriber error:', e);
    }
  }
}

/**
 * Manually notifies subscribers of external queue modifications (e.g. intake form submission).
 * @param {Object} [event={ type: 'queue_updated' }]
 */
export function notifySyncQueueUpdated(event = { type: 'queue_updated' }) {
  notifySubscribers(event);
}

/**
 * Subscribes to sync lifecycle events.
 * @param {Function} callback 
 * @returns {Function} Unsubscribe function
 */
export function subscribeSyncStatus(callback) {
  if (typeof callback === 'function') {
    subscribers.add(callback);
    return () => subscribers.delete(callback);
  }
  return () => {};
}

/**
 * Determines whether a given record is eligible for synchronization.
 * @param {Object} record 
 * @param {boolean} [forceRetryFailed=false]
 * @returns {boolean}
 */
export function isRecordEligible(record, forceRetryFailed = false) {
  if (!record || !record.id) return false;
  // If the record is currently in-flight in the active sync loop, protect it from interference
  if (inFlightIds.has(record.id)) return false;

  const status = record.queue_status || record.syncStatus;

  // Stale 'syncing' records: recover records stranded in 'syncing' from interrupted sessions
  if (status === 'syncing') {
    return true;
  }

  // Newly queued pending records are always eligible
  if (status === 'pending') {
    return true;
  }

  // Synced records: eligible ONLY if they have confirmed server_screening_id, are adult prediction-eligible, but lack authoritative prediction
  if (status === 'synced') {
    const ageNum = record.age != null ? Number(record.age) : (record.payload?.age != null ? Number(record.payload.age) : null);
    const isPredictionEligible = record.prediction_eligible !== false && (ageNum === null || ageNum >= 18);
    if (!isPredictionEligible) {
      return false; // Under-18 / pediatric screening: permanently ineligible for ML predictions
    }
    const hasServerScreening = Boolean(record.server_screening_id);
    const lacksAuthoritative = !record.prediction ||
      record.prediction_source === 'edge' ||
      record.prediction?.meta?.source === 'edge';
    if (hasServerScreening && lacksAuthoritative && (forceRetryFailed || isAuthenticated())) {
      return true;
    }
    return false;
  }

  // Auth errors: only retry when authenticated and force retry is requested (e.g. re-login or manual Sync Now)
  if (status === 'auth_error') {
    if (isAuthenticated() && forceRetryFailed) {
      return true;
    }
    return false;
  }

  // Validation errors: do not blindly retry permanent validation errors;
  // re-evaluate them after the patient-ID resolution fix and retry only if the underlying issue is recoverable
  if (status === 'validation_error') {
    if (forceRetryFailed) {
      const isRecoverablePatientIssue = !record.server_patient_id ||
        (typeof record.last_error === 'string' && /patient/i.test(record.last_error));
      if (isRecoverablePatientIssue) {
        return true;
      }
    }
    return false;
  }

  // Permanent non-retryable records (unless force-retried and recoverable)
  if (record.retryable === false && !forceRetryFailed) {
    return false;
  }

  // Retryable failed records
  if (status === 'failed') {
    const retryCount = record.retry_count || 0;
    if (retryCount >= SYNC_CONFIG.MAX_RETRIES && !forceRetryFailed) {
      return false;
    }

    if (forceRetryFailed) {
      return true;
    }

    // Check bounded exponential backoff timestamp
    if (record.next_retry_at) {
      const retryTime = new Date(record.next_retry_at).getTime();
      if (Date.now() < retryTime) {
        return false; // Still within backoff window
      }
    }

    return true;
  }

  return false;
}

/**
 * Computes next exponential backoff delay in milliseconds.
 * @param {number} retryCount 
 * @returns {number} Delay in ms
 */
export function computeBackoffDelay(retryCount = 0) {
  const exp = Math.min(retryCount, 10);
  const delay = SYNC_CONFIG.BASE_DELAY_MS * Math.pow(2, exp);
  return Math.min(delay, SYNC_CONFIG.MAX_DELAY_MS);
}

/**
 * Synchronizes pending or retryable screening submissions to the backend.
 * @param {Object} [options]
 * @param {boolean} [options.forceRetryFailed=false] Bypass backoff window for manual retries
 * @returns {Promise<Object>} Summary of sync results
 */
export async function syncPendingScreenings(options = {}) {
  const { forceRetryFailed = false } = options;

  // 1. Prevent concurrent sync executions while queueing triggers to preserve retry opportunities
  if (isSyncRunning) {
    if (!pendingSyncOptions) {
      pendingSyncOptions = { forceRetryFailed: false };
    }
    if (options.forceRetryFailed) {
      pendingSyncOptions.forceRetryFailed = true;
    }
    return {
      status: 'in_progress',
      message: 'Sync already running (follow-up queued)',
      syncedCount: 0,
      failedCount: 0
    };
  }

  // 2. Check network connectivity
  const isOnline = typeof navigator !== 'undefined' && 'onLine' in navigator ? navigator.onLine : true;
  if (!isOnline) {
    return {
      status: 'offline',
      message: 'Network is offline',
      syncedCount: 0,
      failedCount: 0
    };
  }

  // 3. Check authentication status and role
  const currentUser = getCurrentUser();
  const token = getAuthToken();

  if (!currentUser) {
    console.warn('[SyncService] No active user session found. Sync aborted.');
    return {
      status: 'unauthenticated',
      message: 'Authentication required for synchronization',
      syncedCount: 0,
      failedCount: 0
    };
  }

  if (currentUser.role !== 'ASHA') {
    console.warn('[SyncService] Current user is not an ASHA worker. Role:', currentUser.role);
    return {
      status: 'unauthenticated',
      message: 'ASHA worker credentials required for screening synchronization',
      syncedCount: 0,
      failedCount: 0
    };
  }

  isSyncRunning = true;
  notifySubscribers({ type: 'sync_start' });

  const summary = {
    status: 'completed',
    totalEligible: 0,
    syncedCount: 0,
    failedCount: 0,
    errors: []
  };

  try {
    const allRecords = await getPendingScreenings();
    const eligibleRecords = allRecords.filter(r => isRecordEligible(r, forceRetryFailed));
    summary.totalEligible = eligibleRecords.length;

    if (eligibleRecords.length === 0) {
      return summary;
    }


    const resolvedPatientMap = getStoredPatientIdMap();

    for (const record of eligibleRecords) {
      inFlightIds.add(record.id);

      try {
        // Mark as 'syncing' in storage before starting request
        await updateScreening(record.id, {
          queue_status: 'syncing',
          syncStatus: 'syncing',
          sync_attempted_at: new Date().toISOString()
        });

        notifySubscribers({
          type: 'record_syncing',
          recordId: record.id,
          patientId: record.patient_id
        });

        // -------------------------------------------------------------------
        // 1. Resolve Patient on Server (Idempotent Pre-Sync Resolution)
        // -------------------------------------------------------------------
        let confirmedPatientId = record.server_patient_id || null;
        const candidateId = record.patient_id || record.patientId;

        // Check if candidate ID was already resolved during this or prior sync sessions
        if (!confirmedPatientId && candidateId && resolvedPatientMap.has(candidateId)) {
          const mappedId = resolvedPatientMap.get(candidateId);
          try {
            const existingMapped = await getPatient(mappedId, token);
            if (existingMapped && existingMapped.patient_id) {
              confirmedPatientId = existingMapped.patient_id;
            }
          } catch (mappedLookupErr) {
            if (mappedLookupErr.status === 404) {
              resolvedPatientMap.delete(candidateId);
              saveStoredPatientIdMap(resolvedPatientMap);
            } else {
              throw mappedLookupErr;
            }
          }
        }

        if (!confirmedPatientId) {
          if (candidateId) {
            try {
              const existing = await getPatient(candidateId, token);
              if (existing && existing.patient_id) {
                confirmedPatientId = existing.patient_id;
                resolvedPatientMap.set(candidateId, confirmedPatientId);
                saveStoredPatientIdMap(resolvedPatientMap);
              }
            } catch (lookupErr) {
              if (lookupErr.status === 404) {
                // Expected: candidateId is a local/mock ID (e.g. 'P-1001') not yet on backend
                confirmedPatientId = null;
              } else {
                // Auth error (401/403) or network/server failure: rethrow so error handler classifies it
                throw lookupErr;
              }
            }
          }

          if (!confirmedPatientId) {
            const patientData = {
              name: record.patientName || record.name || record.payload?.patientName || 'Demo Patient',
              age: record.age != null ? Number(record.age) : (record.payload?.age != null ? Number(record.payload.age) : null),
              gender: record.gender || record.payload?.gender || 'female'
            };

            const created = await createPatient(patientData, token);
            if (!created || !created.patient_id) {
              throw new Error('Server returned an invalid patient response during creation');
            }
            confirmedPatientId = created.patient_id;
          }

          if (candidateId) {
            resolvedPatientMap.set(candidateId, confirmedPatientId);
            saveStoredPatientIdMap(resolvedPatientMap);
            linkPatientId(candidateId, confirmedPatientId);
          }

          // Persist the confirmed server patient ID to IndexedDB BEFORE attempting screening upload.
          await updateScreening(record.id, {
            server_patient_id: confirmedPatientId,
            patient_id: confirmedPatientId,
            patientId: confirmedPatientId,
            payload: {
              ...(record.payload || {}),
              patient_id: confirmedPatientId,
              patientId: confirmedPatientId
            }
          });

          record.server_patient_id = confirmedPatientId;
          record.patient_id = confirmedPatientId;
          record.patientId = confirmedPatientId;

          // Propagate confirmed ID to any other in-memory eligible records with the same local patient ID
          for (const other of eligibleRecords) {
            if (other.id !== record.id && !other.server_patient_id) {
              const otherCandidate = other.patient_id || other.patientId;
              if (otherCandidate === candidateId) {
                other.server_patient_id = confirmedPatientId;
                other.patient_id = confirmedPatientId;
                other.patientId = confirmedPatientId;
              }
            }
          }
        }

        // -------------------------------------------------------------------
        // 2. Resolve Screening on Server (Prevent Duplicate Screenings on Retry)
        // -------------------------------------------------------------------
        let confirmedScreeningId = record.server_screening_id || null;

        if (!confirmedScreeningId) {
          // Canonical payload extraction with confirmed server patient ID
          const basePayload = record.payload || record;
          const payload = sanitizeScreeningPayload({
            ...basePayload,
            patient_id: confirmedPatientId,
            patientId: confirmedPatientId
          });

          // Upload to FastAPI POST /api/screenings with confirmed server patient ID
          const response = await uploadScreening(payload, token);
          confirmedScreeningId = response?.screening_id || null;

          if (!confirmedScreeningId) {
            throw new Error('Server returned an invalid screening response');
          }

          // Immediately persist server_screening_id in IndexedDB.
          await updateScreening(record.id, {
            server_screening_id: confirmedScreeningId,
            server_patient_id: confirmedPatientId,
            patient_id: confirmedPatientId,
            patientId: confirmedPatientId
          });
          record.server_screening_id = confirmedScreeningId;
        }

        // -------------------------------------------------------------------
        // 3. Compute Authoritative Server Prediction (POST /api/screenings/:id/predict)
        // -------------------------------------------------------------------
        const ageNum = record.age != null ? Number(record.age) : (record.payload?.age != null ? Number(record.payload.age) : null);
        const isPredictionEligible = record.prediction_eligible !== false && (ageNum === null || ageNum >= 18);

        let predictionResult = null;
        if (isPredictionEligible) {
          try {
            predictionResult = await predictScreening(confirmedScreeningId, token);
            if (predictionResult && predictionResult.meta) {
              predictionResult.meta.source = 'server';
              predictionResult.meta.screeningId = confirmedScreeningId;
            }
          } catch (predErr) {
            console.warn(`[SyncService] Prediction calculation note for screening ${confirmedScreeningId}:`, predErr.message);
            // If prediction fails with 422 (e.g. model-intake incompatibility),
            // the screening record itself was successfully created and recorded on the server.
            // Retain the provisional edge prediction (or null) and do not reject the screening upload.
            if (predErr.status === 422) {
              predictionResult = record.prediction || null;
            } else {
              throw predErr;
            }
          }
        }

        // -------------------------------------------------------------------
        // 4. Confirmed Complete Sync: Update record status to 'synced'
        // -------------------------------------------------------------------
        await updateScreening(record.id, {
          queue_status: 'synced',
          syncStatus: 'synced',
          synced_at: new Date().toISOString(),
          server_screening_id: confirmedScreeningId,
          server_patient_id: confirmedPatientId,
          patient_id: confirmedPatientId,
          patientId: confirmedPatientId,
          prediction: predictionResult,
          prediction_source: predictionResult ? 'server' : null,
          last_error: null,
          retryable: false
        });

        summary.syncedCount++;
        notifySubscribers({
          type: 'record_synced',
          recordId: record.id,
          patientId: confirmedPatientId,
          screeningId: confirmedScreeningId,
          prediction: predictionResult,
          response: { screening_id: confirmedScreeningId }
        });

      } catch (err) {
        summary.failedCount++;
        const currentRetry = (record.retry_count || 0) + 1;
        const statusCode = err.status || 0;

        let newStatus = 'failed';
        let retryable = true;
        let errorMessage = err.message || 'Unknown network error';
        let nextRetryAt = null;

        // Classify HTTP response error
        if (statusCode === 401 || statusCode === 403) {
          // Auth/Forbidden error: Do NOT retry repeatedly
          newStatus = 'auth_error';
          retryable = false;
          errorMessage = `HTTP ${statusCode}: Unauthorized or insufficient permissions`;
        } else if (statusCode === 400 || statusCode === 422) {
          // Validation error (e.g. invalid patient_id, schema mismatch): Do NOT retry endlessly without correction
          newStatus = 'validation_error';
          retryable = false;
          errorMessage = `HTTP ${statusCode} Validation Error: ${err.message || 'Backend validation rejected'}`;
        } else if (statusCode >= 500) {
          // 5xx Server error: Retryable with exponential backoff
          newStatus = 'failed';
          retryable = true;
          const delay = computeBackoffDelay(currentRetry);
          nextRetryAt = new Date(Date.now() + delay).toISOString();
          errorMessage = `HTTP ${statusCode} Server Error: ${err.message || 'Internal server error'}`;
        } else {
          // Network error (offline, DNS, timeout, TypeError)
          newStatus = 'failed';
          retryable = true;
          const delay = computeBackoffDelay(currentRetry);
          nextRetryAt = new Date(Date.now() + delay).toISOString();
          errorMessage = `Network error: ${err.message || 'Failed to connect to backend'}`;
        }

        await updateScreening(record.id, {
          queue_status: newStatus,
          syncStatus: newStatus,
          retry_count: currentRetry,
          retryable,
          last_error: errorMessage,
          next_retry_at: nextRetryAt,
          last_failed_at: new Date().toISOString()
        });

        summary.errors.push({
          recordId: record.id,
          error: errorMessage,
          status: newStatus
        });

        notifySubscribers({
          type: 'record_failed',
          recordId: record.id,
          error: errorMessage,
          status: newStatus
        });

        console.warn(`[SyncService] Record ${record.id} sync failed (${newStatus}): ${errorMessage}`);
      } finally {
        inFlightIds.delete(record.id);
      }
    }

    return summary;
  } finally {
    isSyncRunning = false;
    notifySubscribers({ type: 'sync_complete', summary });

    // Execute queued follow-up sync if requested during active run
    if (pendingSyncOptions) {
      const nextOpts = pendingSyncOptions;
      pendingSyncOptions = null;
      setTimeout(() => {
        syncPendingScreenings(nextOpts).catch((err) => {
          console.warn('[SyncService] Follow-up queued sync error:', err);
        });
      }, 50);
    }
  }
}

/**
 * Triggers manual synchronization on demand.
 * @param {boolean} [forceRetryFailed=true]
 * @returns {Promise<Object>}
 */
export async function triggerManualSync(forceRetryFailed = true) {
  return await syncPendingScreenings({ forceRetryFailed });
}

/**
 * Initializes automatic synchronization listeners:
 * - Listens for browser 'online' transition.
 * - Attempts immediate sync if already online and authenticated.
 * @returns {Function} Cleanup function to stop listeners
 */
export function initSyncQueue() {
  if (typeof window === 'undefined') {
    return () => {};
  }

  if (isInitialized) {
    return stopSyncQueue;
  }

  onlineListener = () => {
    syncPendingScreenings({ forceRetryFailed: true }).catch((err) => {
      console.warn('[SyncService] Auto-sync on online event encountered an error:', err);
    });
  };

  window.addEventListener('online', onlineListener);
  isInitialized = true;

  // Startup trigger: If online and user is authenticated, run sync
  if (navigator.onLine && isAuthenticated()) {
    // Non-blocking timeout so app initialization completes first
    setTimeout(() => {
      syncPendingScreenings({ forceRetryFailed: true }).catch((err) => {
        console.warn('[SyncService] Startup sync encountered an error:', err);
      });
    }, 500);
  }

  return stopSyncQueue;
}

/**
 * Tears down synchronization event listeners and resets state.
 */
export function stopSyncQueue() {
  if (typeof window !== 'undefined' && onlineListener) {
    window.removeEventListener('online', onlineListener);
    onlineListener = null;
  }
  isInitialized = false;
  isSyncRunning = false;
  pendingSyncOptions = null;
  inFlightIds.clear();
}

/**
 * Returns current snapshot of sync queue status.
 * @returns {Object}
 */
export function getSyncStatusSnapshot() {
  return {
    isSyncRunning,
    inFlightCount: inFlightIds.size,
    isInitialized
  };
}

export const syncService = {
  syncPendingScreenings,
  triggerManualSync,
  initSyncQueue,
  stopSyncQueue,
  isRecordEligible,
  computeBackoffDelay,
  getSyncStatusSnapshot,
  subscribeSyncStatus,
  notifySyncQueueUpdated,
  SYNC_CONFIG
};

export default syncService;
