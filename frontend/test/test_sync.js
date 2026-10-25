import 'fake-indexeddb/auto';
import assert from 'node:assert';

// Mock localStorage on globalThis for Node.js test environment
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

// Event target mock for window
class MockWindow {
  constructor() {
    this.listeners = new Map();
    this.localStorage = globalThis.localStorage;
  }
  addEventListener(event, fn) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(fn);
  }
  removeEventListener(event, fn) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).delete(fn);
    }
  }
  dispatchEvent(event) {
    const fns = this.listeners.get(event.type);
    if (fns) {
      for (const fn of fns) fn(event);
    }
  }
}

globalThis.window = new MockWindow();
if (!globalThis.navigator) {
  globalThis.navigator = { onLine: true };
} else {
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true, writable: true });
}

// Import database, storage, auth, and syncService
import { db } from '../src/services/db.js';
import {
  enqueueScreening,
  getPendingScreenings,
  getScreeningById,
  clearAllScreenings
} from '../src/services/storage.js';
import { login, logout } from '../src/services/auth.js';
import {
  syncPendingScreenings,
  triggerManualSync,
  initSyncQueue,
  stopSyncQueue,
  computeBackoffDelay,
  isRecordEligible
} from '../src/services/syncService.js';

async function runSyncTests() {
  console.log('--- Starting Sync Service Test Suite ---');
  let passed = 0;
  let total = 0;

  async function test(name, fn) {
    total++;
    try {
      await fn();
      passed++;
      console.log(`✓ [PASS] ${name}`);
    } catch (err) {
      console.error(`✗ [FAIL] ${name}:`, err);
      throw err;
    }
  }

  // Setup: Log in as ASHA worker
  login('asha001', 'asha123');

  // Helper to create mock fetch responses
  let mockFetchHandler = null;
  globalThis.fetch = async (url, options) => {
    if (mockFetchHandler) {
      return await mockFetchHandler(url, options);
    }
    throw new Error('Unhandled fetch call');
  };

  // Test 1: Bounded exponential backoff computation
  await test('Bounded exponential backoff delay calculation', async () => {
    const d0 = computeBackoffDelay(0);
    const d1 = computeBackoffDelay(1);
    const d2 = computeBackoffDelay(2);
    const d10 = computeBackoffDelay(10);

    assert.strictEqual(d0, 1500, 'Retry 0 is base 1500ms');
    assert.strictEqual(d1, 3000, 'Retry 1 is 3000ms');
    assert.strictEqual(d2, 6000, 'Retry 2 is 6000ms');
    assert.strictEqual(d10, 60000, 'Max delay capped at 60000ms');
  });

  // Test 2: Successful upload and status update to 'synced'
  await test('Successful upload marks record synced and records server screening_id', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-1001',
      age: 45,
      gender: 'female',
      systolic_bp: 130,
      diastolic_bp: 85,
      blood_glucose: 120,
      smoking_history: 'never',
      alcohol_use: 'never',
      physical_activity: 'moderate',
      family_history_diabetes: 'yes',
      family_history_hypertension: 'no',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no'
    });

    let uploadedPayload = null;
    let authHeader = null;

    mockFetchHandler = async (url, options) => {
      uploadedPayload = JSON.parse(options.body);
      authHeader = options.headers['Authorization'];
      return {
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({
          screening_id: 'S-7788',
          patient_id: 'P-1001',
          status: 'created'
        })
      };
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(res.failedCount, 0);

    assert.ok(authHeader && authHeader.startsWith('Bearer eyJ'), 'Bearer token attached from auth session');
    assert.strictEqual(uploadedPayload.patient_id, 'P-1001');
    assert.strictEqual(uploadedPayload.systolic_bp, 130);

    const syncedRecord = await getScreeningById(created.id);
    assert.strictEqual(syncedRecord.queue_status, 'synced');
    assert.strictEqual(syncedRecord.syncStatus, 'synced');
    assert.strictEqual(syncedRecord.server_screening_id, 'S-7788');
    assert.ok(syncedRecord.synced_at);
  });

  // Test 3: Network failure retains the record for retry
  await test('Network failure retains record, increments retry_count, and sets backoff', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-1002',
      age: 50,
      gender: 'male',
      systolic_bp: 140,
      diastolic_bp: 90
    });

    // Mock network drop (TypeError)
    mockFetchHandler = async () => {
      throw new TypeError('Failed to fetch');
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 0);
    assert.strictEqual(res.failedCount, 1);

    const failedRecord = await getScreeningById(created.id);
    assert.strictEqual(failedRecord.queue_status, 'failed');
    assert.strictEqual(failedRecord.retry_count, 1);
    assert.strictEqual(failedRecord.retryable, true);
    assert.ok(failedRecord.next_retry_at, 'Next retry timestamp is recorded');
    assert.ok(failedRecord.last_error.includes('Network error'));
    assert.strictEqual(failedRecord.payload.systolic_bp, 140, 'Screening data strictly preserved');
  });

  // Test 4: HTTP 401/403 authorization error handling
  await test('HTTP 401/403 marks record auth_error and prevents rapid retry loop', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-1003',
      age: 38,
      systolic_bp: 120
    });

    mockFetchHandler = async () => {
      return {
        ok: false,
        status: 401,
        headers: { get: () => 'application/json' },
        json: async () => ({ detail: 'Token expired or invalid' })
      };
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.failedCount, 1);

    const record = await getScreeningById(created.id);
    assert.strictEqual(record.queue_status, 'auth_error');
    assert.strictEqual(record.retryable, false);
    assert.ok(record.last_error.includes('HTTP 401'));

    // Next sync run should NOT pick up auth_error records
    assert.strictEqual(isRecordEligible(record), false, 'auth_error is not eligible for auto-sync');
  });

  // Test 5: HTTP 400/422 validation error handling
  await test('HTTP 400/422 validation error preserves record and prevents retry loop', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-9999-NOTFOUND',
      age: 60,
      systolic_bp: 155
    });

    mockFetchHandler = async () => {
      return {
        ok: false,
        status: 400,
        headers: { get: () => 'application/json' },
        json: async () => ({ detail: 'Invalid patient_id' })
      };
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.failedCount, 1);

    const record = await getScreeningById(created.id);
    assert.strictEqual(record.queue_status, 'validation_error');
    assert.strictEqual(record.retryable, false);
    assert.ok(record.last_error.includes('HTTP 400'));
    assert.strictEqual(record.payload.systolic_bp, 155, 'Validation error record remains intact');

    // Next sync run should NOT retry validation_error without correction
    assert.strictEqual(isRecordEligible(record), false, 'validation_error is not re-attempted');
  });

  // Test 6: HTTP 5xx server error with retry metadata
  await test('HTTP 500/503 server error marks record failed and schedules exponential backoff', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-1005',
      age: 52,
      systolic_bp: 138
    });

    mockFetchHandler = async () => {
      return {
        ok: false,
        status: 503,
        headers: { get: () => 'application/json' },
        json: async () => ({ detail: 'Database connection temporarily unavailable' })
      };
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.failedCount, 1);

    const record = await getScreeningById(created.id);
    assert.strictEqual(record.queue_status, 'failed');
    assert.strictEqual(record.retryable, true);
    assert.strictEqual(record.retry_count, 1);
    assert.ok(record.last_error.includes('HTTP 503'));
    assert.ok(record.next_retry_at);
  });

  // Test 7: Duplicate and concurrent sync prevention
  await test('Concurrent sync prevention prevents multiple uploads of same record', async () => {
    await clearAllScreenings();

    await enqueueScreening({ patient_id: 'P-1006', systolic_bp: 125 });

    let uploadCount = 0;
    mockFetchHandler = async () => {
      uploadCount++;
      // Simulate slow network request
      await new Promise(r => setTimeout(r, 50));
      return {
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ screening_id: 'S-CONCURRENT', status: 'created' })
      };
    };

    // Trigger two sync operations concurrently
    const [run1, run2] = await Promise.all([
      syncPendingScreenings(),
      syncPendingScreenings()
    ]);

    assert.strictEqual(uploadCount, 1, 'Upload endpoint called exactly once');
    assert.ok(run1.status === 'completed' || run2.status === 'completed');
    assert.ok(run1.status === 'in_progress' || run2.status === 'in_progress');
  });

  // Test 8: Offline-to-online trigger and cleanup
  await test('Offline-to-online event listener triggers sync and cleans up properly', async () => {
    await clearAllScreenings();

    await enqueueScreening({ patient_id: 'P-1007', systolic_bp: 122 });

    let syncTriggered = false;
    mockFetchHandler = async () => {
      syncTriggered = true;
      return {
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ screening_id: 'S-ONLINE-EVT', status: 'created' })
      };
    };

    const cleanup = initSyncQueue();
    assert.strictEqual(typeof cleanup, 'function');

    // Simulate browser coming online
    globalThis.window.dispatchEvent({ type: 'online' });

    // Allow async microtask turn
    await new Promise(r => setTimeout(r, 60));
    assert.strictEqual(syncTriggered, true, 'Online event triggered sync attempt');

    // Clean up
    cleanup();
    assert.strictEqual(globalThis.window.listeners.get('online')?.size || 0, 0, 'Online listener removed cleanly');
  });

  // Test 9: Complete data preservation on sync failure
  await test('Screening clinical data is strictly preserved across repeated failure cycles', async () => {
    await clearAllScreenings();

    const inputData = {
      patient_id: 'P-1008',
      age: 48,
      gender: 'female',
      smoking_history: 'former',
      alcohol_use: 'weekly',
      physical_activity: 'moderate',
      waist_circumference: 84.5,
      systolic_bp: 144,
      diastolic_bp: 92,
      blood_glucose: 135,
      height: 160,
      weight: 65,
      bmi: 25.39,
      family_history_diabetes: 'yes',
      family_history_hypertension: 'yes',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'yes',
      prev_cvd: 'no',
      on_bp_medication: 'yes',
      symptoms: ['dizziness_headache', 'fatigue'],
      notes: 'Rural health sub-center screening.'
    };

    const enqueued = await enqueueScreening(inputData);

    // Fail 3 times
    mockFetchHandler = async () => {
      throw new TypeError('Network timeout');
    };

    await syncPendingScreenings({ forceRetryFailed: true });
    await syncPendingScreenings({ forceRetryFailed: true });
    await syncPendingScreenings({ forceRetryFailed: true });

    const stored = await getScreeningById(enqueued.id);
    assert.strictEqual(stored.retry_count, 3);
    assert.strictEqual(stored.payload.patient_id, 'P-1008');
    assert.strictEqual(stored.payload.systolic_bp, 144);
    assert.strictEqual(stored.payload.diastolic_bp, 92);
    assert.strictEqual(stored.payload.waist_circumference, 84.5);
    assert.strictEqual(stored.payload.bmi, 25.39);
    assert.strictEqual(stored.payload.symptoms, 'dizziness_headache, fatigue');
    assert.strictEqual(stored.payload.notes, 'Rural health sub-center screening.');
    assert.strictEqual(stored.payload.on_bp_medication, 'yes');
  });

  console.log(`\nAll sync tests passed! Passed: ${passed}/${total}`);
}

runSyncTests().catch((err) => {
  console.error('Fatal error in sync test suite:', err);
  process.exit(1);
});
