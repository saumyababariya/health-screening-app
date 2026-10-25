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
import { uploadScreening } from './api.js';
import { getCurrentUser, getAuthToken, isAuthenticated } from './auth.js';

// Configuration
export const SYNC_CONFIG = {
  BASE_DELAY_MS: 1500,
  MAX_DELAY_MS: 60000,
  MAX_RETRIES: 5
};

// Internal synchronization state
let isSyncRunning = false;
const inFlightIds = new Set();
let onlineListener = null;
let isInitialized = false;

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
  if (inFlightIds.has(record.id)) return false;

  const status = record.queue_status || record.syncStatus;

  // Newly queued pending records are always eligible
  if (status === 'pending') {
    return true;
  }

  // Already synced records are never re-synced
  if (status === 'synced') {
    return false;
  }

  // Non-retryable validation or auth errors cannot be retried without user correction
  if (status === 'validation_error' || status === 'auth_error' || record.retryable === false) {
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

  // 1. Prevent concurrent sync executions
  if (isSyncRunning) {
    console.log('[SyncService] Sync already in progress, skipping concurrent invocation.');
    return {
      status: 'in_progress',
      message: 'Sync already running',
      syncedCount: 0,
      failedCount: 0
    };
  }

  // 2. Check network connectivity
  const isOnline = typeof navigator !== 'undefined' && 'onLine' in navigator ? navigator.onLine : true;
  if (!isOnline) {
    console.log('[SyncService] System is offline. Sync aborted.');
    return {
      status: 'offline',
      message: 'Network is offline',
      syncedCount: 0,
      failedCount: 0
    };
  }

  // 3. Check authentication status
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
      console.log('[SyncService] No eligible pending records to synchronize.');
      return summary;
    }

    console.log(`[SyncService] Starting sync for ${eligibleRecords.length} eligible record(s)...`);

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

        // Canonical payload extraction with strict privacy filtering
        const payload = sanitizeScreeningPayload(record.payload || record);

        // Upload to FastAPI POST /api/screenings
        const response = await uploadScreening(payload, token);

        // Confirmed Success: Update record status to 'synced'
        const updated = await updateScreening(record.id, {
          queue_status: 'synced',
          syncStatus: 'synced',
          synced_at: new Date().toISOString(),
          server_screening_id: response?.screening_id || null,
          last_error: null,
          retryable: false
        });

        summary.syncedCount++;
        notifySubscribers({
          type: 'record_synced',
          recordId: record.id,
          patientId: record.patient_id,
          response
        });

        console.log(`[SyncService] Record ${record.id} synced successfully (Server SID: ${response?.screening_id}).`);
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
    console.log('[SyncService] Browser transitioned online. Initiating auto-sync...');
    syncPendingScreenings().catch((err) => {
      console.warn('[SyncService] Auto-sync on online event encountered an error:', err);
    });
  };

  window.addEventListener('online', onlineListener);
  isInitialized = true;

  // Startup trigger: If online and user is authenticated, run sync
  if (navigator.onLine && isAuthenticated()) {
    // Non-blocking timeout so app initialization completes first
    setTimeout(() => {
      syncPendingScreenings().catch((err) => {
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
