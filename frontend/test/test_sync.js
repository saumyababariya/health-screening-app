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
import {
  enqueueScreening,
  getPendingScreenings,
  getScreeningById,
  updateScreening,
  clearAllScreenings
} from '../src/services/storage.js';
import { login } from '../src/services/auth.js';
import {
  syncPendingScreenings,
  initSyncQueue,
  computeBackoffDelay,
  isRecordEligible
} from '../src/services/syncService.js';
import { evaluateEdgeRisk } from '../src/services/edgeScorer.js';

const mockPredictionPayload = (screeningId = 'S-TEST') => ({
  hypertension: {
    diseaseName: 'Hypertension Risk',
    riskLevel: 'High',
    probability: null,
    probabilityLabel: null,
    method: 'rule',
    factors: ['Elevated Systolic BP (150 mmHg ≥ 140)'],
    recommendation: 'Urgent referral for anti-hypertensive evaluation.'
  },
  diabetes: {
    diseaseName: 'Diabetes Risk',
    riskLevel: 'Low',
    probability: 4.5,
    probabilityLabel: '5%',
    method: 'model',
    factors: ['Blood Glucose Level (110 mg/dL)'],
    recommendation: 'Maintain healthy diet.'
  },
  cvd: {
    diseaseName: 'Cardiovascular (CVD) Risk',
    riskLevel: 'Medium',
    probability: 18.2,
    probabilityLabel: '18%',
    method: 'model',
    factors: ['Age (50 Years)'],
    recommendation: 'Regular blood pressure monitoring.'
  },
  meta: {
    screeningId,
    source: 'server',
    estimatedFields: [],
    assumptions: [],
    warnings: [],
    reportedHistory: { diabetes: false, hypertension: false, cvd: false, onBpMedication: false },
    modelVersion: '2.0.0',
    predictedAt: new Date().toISOString()
  }
});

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

  // Helper to create mock fetch responses
  let mockFetchHandler = null;
  globalThis.fetch = async (url, options = {}) => {
    if (mockFetchHandler) {
      return await mockFetchHandler(url, options);
    }
    if (url.includes('/api/auth/login')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          access_token: 'fake-unit-test-token-not-a-server-jwt',
          token_type: 'bearer',
          user: {
            user_id: 'ASHA001',
            name: 'Demo ASHA Worker',
            username: 'asha001',
            role: 'ASHA'
          }
        })
      };
    }
    throw new Error(`Unhandled fetch call: ${options.method || 'GET'} ${url}`);
  };

  // Setup: Log in as ASHA worker via mock backend response
  await login('asha001', 'mock_test_password');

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
    let predictionCalled = false;

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/api/patients/P-1001')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ patient_id: 'P-1001', name: 'Demo Patient' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        predictionCalled = true;
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-7788')
        };
      }
      if (method === 'POST' && url.endsWith('/api/screenings')) {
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
      }
      throw new Error(`Unhandled request in Test 2: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(res.failedCount, 0);

    assert.ok(authHeader && authHeader.startsWith('Bearer fake-unit-test-token'), 'Bearer token attached from auth session');
    assert.strictEqual(uploadedPayload.patient_id, 'P-1001');
    assert.strictEqual(uploadedPayload.systolic_bp, 130);
    assert.strictEqual(predictionCalled, true, 'Prediction endpoint invoked following screening upload');

    const syncedRecord = await getScreeningById(created.id);
    assert.strictEqual(syncedRecord.queue_status, 'synced');
    assert.strictEqual(syncedRecord.syncStatus, 'synced');
    assert.strictEqual(syncedRecord.server_screening_id, 'S-7788');
    assert.ok(syncedRecord.synced_at);
    assert.ok(syncedRecord.prediction, 'Prediction stored in IndexedDB');
    assert.strictEqual(syncedRecord.prediction_source, 'server');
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
    mockFetchHandler = async (url, options) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/api/patients/')) {
        const pid = url.split('/').pop();
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ patient_id: pid, name: 'Patient' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-CONCURRENT')
        };
      }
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
    mockFetchHandler = async (url, options) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/api/patients/')) {
        const pid = url.split('/').pop();
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ patient_id: pid, name: 'Patient' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-ONLINE-EVT')
        };
      }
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

  // Test 10: Unknown local patient ID triggers server registration before screening upload
  await test('Unknown local patient ID creates patient then uploads screening with server patient ID', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-UNKNOWN-LOCAL',
      patientName: 'Kavita Devi',
      age: 42,
      gender: 'female',
      systolic_bp: 132,
      diastolic_bp: 86
    });

    const calls = [];
    mockFetchHandler = async (url, options) => {
      const method = (options.method || 'GET').toUpperCase();
      calls.push({ method, url });

      if (method === 'GET' && url.includes('/api/patients/P-UNKNOWN-LOCAL')) {
        return {
          ok: false,
          status: 404,
          headers: { get: () => 'application/json' },
          json: async () => ({ detail: 'Patient not found' })
        };
      }

      if (method === 'POST' && url.endsWith('/api/patients')) {
        const body = JSON.parse(options.body);
        assert.strictEqual(body.name, 'Kavita Devi');
        assert.strictEqual(body.age, 42);
        assert.strictEqual(body.gender, 'female');
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ patient_id: 'P-SERVER-8888', name: body.name })
        };
      }

      if (method === 'POST' && url.endsWith('/api/screenings')) {
        const body = JSON.parse(options.body);
        assert.strictEqual(body.patient_id, 'P-SERVER-8888', 'Screening upload uses confirmed server patient ID');
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-9911', patient_id: 'P-SERVER-8888', status: 'created' })
        };
      }

      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-9911')
        };
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(res.failedCount, 0);

    assert.strictEqual(calls.length, 4);
    assert.strictEqual(calls[0].method, 'GET');
    assert.ok(calls[0].url.includes('/api/patients/P-UNKNOWN-LOCAL'));
    assert.strictEqual(calls[1].method, 'POST');
    assert.ok(calls[1].url.endsWith('/api/patients'));
    assert.strictEqual(calls[2].method, 'POST');
    assert.ok(calls[2].url.endsWith('/api/screenings'));
    assert.strictEqual(calls[3].method, 'POST');
    assert.ok(calls[3].url.includes('/api/screenings/S-9911/predict'));

    const record = await getScreeningById(created.id);
    assert.strictEqual(record.queue_status, 'synced');
    assert.strictEqual(record.server_patient_id, 'P-SERVER-8888');
    assert.strictEqual(record.patient_id, 'P-SERVER-8888');
    assert.ok(record.prediction);
    assert.strictEqual(record.prediction_source, 'server');
  });

  // Test 11: Retry after patient creation reuses confirmed server patient ID without re-creating
  await test('Retry after patient creation reuses confirmed server patient ID without re-creating', async () => {
    await clearAllScreenings();

    await enqueueScreening({
      patient_id: 'P-TEMP-001',
      server_patient_id: 'P-SERVER-CONFIRMED',
      patientName: 'Sunita Sharma',
      age: 50,
      gender: 'female',
      systolic_bp: 140
    });

    let createPatientCalled = false;
    let getPatientCalled = false;
    let screeningUploaded = false;
    let predictCalled = false;

    mockFetchHandler = async (url, options) => {
      const method = (options.method || 'GET').toUpperCase();
      if (url.includes('/api/patients')) {
        if (method === 'POST') createPatientCalled = true;
        if (method === 'GET') getPatientCalled = true;
      }
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        screeningUploaded = true;
        const body = JSON.parse(options.body);
        assert.strictEqual(body.patient_id, 'P-SERVER-CONFIRMED');
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-RETRY-01', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        predictCalled = true;
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-RETRY-01')
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(createPatientCalled, false, 'createPatient must NOT be called when server_patient_id is already present');
    assert.strictEqual(getPatientCalled, false, 'getPatient is skipped when server_patient_id is already confirmed');
    assert.strictEqual(screeningUploaded, true);
    assert.strictEqual(predictCalled, true);
  });

  // Test 12: Failure during screening upload preserves server_patient_id in IndexedDB
  await test('Failure during screening upload preserves server_patient_id in IndexedDB', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-LOCAL-DROP',
      patientName: 'Amit Patel',
      age: 55,
      gender: 'male',
      systolic_bp: 150
    });

    let patientCreatedCount = 0;
    mockFetchHandler = async (url, options) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/api/patients/P-LOCAL-DROP')) {
        return {
          ok: false,
          status: 404,
          headers: { get: () => 'application/json' },
          json: async () => ({ detail: 'Not found' })
        };
      }
      if (method === 'POST' && url.endsWith('/api/patients')) {
        patientCreatedCount++;
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ patient_id: 'P-SERVER-PERSISTED' })
        };
      }
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        // Drop connection or 503 during screening upload
        return {
          ok: false,
          status: 503,
          headers: { get: () => 'application/json' },
          json: async () => ({ detail: 'Screening service temporarily unavailable' })
        };
      }
      throw new Error(`Unhandled request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.failedCount, 1);
    assert.strictEqual(patientCreatedCount, 1);

    // Verify record in IndexedDB preserved server_patient_id
    const updatedRecord = await getScreeningById(created.id);
    assert.strictEqual(updatedRecord.queue_status, 'failed');
    assert.strictEqual(updatedRecord.server_patient_id, 'P-SERVER-PERSISTED', 'server_patient_id is persisted before screening upload');
    assert.strictEqual(updatedRecord.patient_id, 'P-SERVER-PERSISTED');
  });

  // Test 13: Prevention of duplicate patient creation across multiple sync retries
  await test('Subsequent sync retries for failed screening do not create duplicate patient', async () => {
    // Re-sync the failed record from Test 12
    const allPending = await getPendingScreenings();
    assert.strictEqual(allPending.length, 1);
    assert.strictEqual(allPending[0].server_patient_id, 'P-SERVER-PERSISTED');

    let createPatientCalled = false;
    let screeningUploadCalled = false;
    let predictCalled = false;

    mockFetchHandler = async (url, options) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/api/patients')) {
        createPatientCalled = true;
      }
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        screeningUploadCalled = true;
        const body = JSON.parse(options.body);
        assert.strictEqual(body.patient_id, 'P-SERVER-PERSISTED');
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-RETRY-SUCCESS', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        predictCalled = true;
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-RETRY-SUCCESS')
        };
      }
      throw new Error(`Unhandled request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(createPatientCalled, false, 'Duplicate patient was prevented on retry');
    assert.strictEqual(screeningUploadCalled, true);
    assert.strictEqual(predictCalled, true);

    const finalized = await getScreeningById(allPending[0].id);
    assert.strictEqual(finalized.queue_status, 'synced');
    assert.strictEqual(finalized.server_screening_id, 'S-RETRY-SUCCESS');
    assert.ok(finalized.prediction);
  });

  // Test 14: Successful real prediction call following screening creation stores prediction cards
  await test('Successful real prediction call following screening creation stores prediction cards', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-PRED-SUCCESS',
      server_patient_id: 'P-PRED-CONFIRMED',
      age: 48,
      gender: 'female',
      systolic_bp: 142,
      diastolic_bp: 90,
      blood_glucose: 125,
      smoking_history: 'never',
      alcohol_use: 'never',
      physical_activity: 'moderate'
    });

    let screeningUploaded = false;
    let predictionCalled = false;
    let predictAuthHeader = null;

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        screeningUploaded = true;
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-PRED-9901', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/api/screenings/S-PRED-9901/predict')) {
        predictionCalled = true;
        predictAuthHeader = options.headers['Authorization'];
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-PRED-9901')
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(screeningUploaded, true, 'Screening uploaded');
    assert.strictEqual(predictionCalled, true, 'Prediction endpoint called');
    assert.ok(predictAuthHeader && predictAuthHeader.startsWith('Bearer fake-unit-test-token'), 'JWT token passed to prediction API');

    const syncedRecord = await getScreeningById(created.id);
    assert.strictEqual(syncedRecord.queue_status, 'synced');
    assert.strictEqual(syncedRecord.server_screening_id, 'S-PRED-9901');
    assert.ok(syncedRecord.prediction, 'Prediction object saved to IndexedDB');
    assert.strictEqual(syncedRecord.prediction.meta.screeningId, 'S-PRED-9901');
    assert.strictEqual(syncedRecord.prediction_source, 'server');
  });

  // Test 15: Failure during prediction preserves server_screening_id and reuses it on retry without duplicate upload
  await test('Failure during prediction preserves server_screening_id and prevents duplicate screening on retry', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-PARTIAL-DROP',
      server_patient_id: 'P-CONFIRMED-DROP',
      age: 52,
      gender: 'male',
      systolic_bp: 148
    });

    let uploadScreeningCalls = 0;
    let predictionCalls = 0;

    // Cycle 1: Screening upload succeeds, but predictScreening returns HTTP 500
    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        uploadScreeningCalls++;
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-PARTIAL-77', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        predictionCalls++;
        return {
          ok: false,
          status: 500,
          headers: { get: () => 'application/json' },
          json: async () => ({ detail: 'Model pipeline temporary timeout' })
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res1 = await syncPendingScreenings();
    assert.strictEqual(res1.failedCount, 1);
    assert.strictEqual(uploadScreeningCalls, 1);
    assert.strictEqual(predictionCalls, 1);

    // Verify record in IndexedDB preserved server_screening_id
    const failedRecord = await getScreeningById(created.id);
    assert.strictEqual(failedRecord.queue_status, 'failed');
    assert.strictEqual(failedRecord.server_screening_id, 'S-PARTIAL-77', 'server_screening_id must be preserved even if prediction failed');

    // Cycle 2: Retry with forceRetryFailed: true
    // uploadScreening must NOT be called again!
    let uploadScreeningRetryCalls = 0;
    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        uploadScreeningRetryCalls++;
        throw new Error('DUPLICATE SCREENING: uploadScreening should NOT have been called!');
      }
      if (method === 'POST' && url.includes('/api/screenings/S-PARTIAL-77/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-PARTIAL-77')
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res2 = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(res2.syncedCount, 1);
    assert.strictEqual(uploadScreeningRetryCalls, 0, 'No duplicate screening upload on retry');

    const finalized = await getScreeningById(created.id);
    assert.strictEqual(finalized.queue_status, 'synced');
    assert.strictEqual(finalized.server_screening_id, 'S-PARTIAL-77');
    assert.ok(finalized.prediction);
  });

  // Test 16: Expired authentication during prediction marks auth_error and preserves screening ID
  await test('Expired authentication during prediction marks auth_error and preserves screening ID', async () => {
    await clearAllScreenings();

    const created = await enqueueScreening({
      patient_id: 'P-AUTH-DROP',
      server_patient_id: 'P-AUTH-PATIENT',
      server_screening_id: 'S-ALREADY-UPLOADED',
      age: 44,
      gender: 'female',
      systolic_bp: 130
    });

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: false,
          status: 401,
          headers: { get: () => 'application/json' },
          json: async () => ({ detail: 'Token signature expired' })
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.failedCount, 1);

    const record = await getScreeningById(created.id);
    assert.strictEqual(record.queue_status, 'auth_error');
    assert.strictEqual(record.retryable, false);
    assert.strictEqual(record.server_screening_id, 'S-ALREADY-UPLOADED', 'Screening ID preserved');
  });

  // Test 17: Offline provisional edge result is replaced with authoritative server result after sync
  await test('Offline provisional edge result is replaced with authoritative server result after sync', async () => {
    await clearAllScreenings();

    const sampleScreening = {
      patient_id: 'P-EDGE-REPLACE',
      server_patient_id: 'P-SERVER-EDGE',
      age: 55,
      gender: 'female',
      smoking_history: 'never',
      systolic_bp: 150,
      diastolic_bp: 92,
      blood_glucose: 120,
      height: 160,
      weight: 72,
      bmi: 28.1,
      family_history_diabetes: 'no',
      family_history_hypertension: 'no',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no'
    };

    // 1. Compute provisional edge prediction offline
    const provisionalEdge = evaluateEdgeRisk(sampleScreening);
    assert.ok(provisionalEdge, 'Edge prediction computed');
    assert.strictEqual(provisionalEdge.meta.source, 'edge');
    assert.strictEqual(provisionalEdge.meta.explanationPending, true);
    assert.strictEqual(provisionalEdge.diabetes.factors.length, 0, 'No SHAP factors offline');

    // 2. Enqueue with edge prediction
    const enqueued = await enqueueScreening({
      ...sampleScreening,
      prediction: provisionalEdge,
      prediction_source: 'edge'
    });

    const initial = await getScreeningById(enqueued.id);
    assert.strictEqual(initial.prediction.meta.source, 'edge');
    assert.strictEqual(initial.prediction_source, 'edge');

    // 3. Sync runs online
    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-AUTHORITATIVE-01', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            ...mockPredictionPayload('S-AUTHORITATIVE-01'),
            diabetes: {
              diseaseName: 'Diabetes Risk',
              riskLevel: 'Low',
              probability: 4.2,
              probabilityLabel: '4%',
              method: 'model',
              factors: ['Blood Glucose Level (120 mg/dL)', 'Body Mass Index (28.1 kg/m²)', 'Age (55 Years)'],
              recommendation: 'Blood glucose within normal range.'
            }
          })
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 1);

    // 4. Verify authoritative server response replaced the provisional edge result
    const synced = await getScreeningById(enqueued.id);
    assert.strictEqual(synced.queue_status, 'synced');
    assert.strictEqual(synced.prediction_source, 'server');
    assert.strictEqual(synced.prediction.meta.screeningId, 'S-AUTHORITATIVE-01');
    assert.strictEqual(synced.prediction.meta.source, 'server');
    assert.strictEqual(synced.prediction.diabetes.factors.length, 3, 'Authoritative SHAP factors now present');
    assert.ok(synced.prediction.diabetes.factors[0].includes('Blood Glucose Level'));
  });

  // Test 18: Stale 'syncing' records are safely recovered without interfering with in-flight records
  await test('Stale syncing records are safely recovered without interfering with active in-flight records', async () => {
    await clearAllScreenings();

    const enqueued = await enqueueScreening({
      patient_id: 'P-STALE-SYNCING',
      age: 45,
      gender: 'female',
      systolic_bp: 130,
      diastolic_bp: 80
    });

    // Simulate an interrupted sync session that left record in 'syncing' state
    await updateScreening(enqueued.id, {
      queue_status: 'syncing',
      syncStatus: 'syncing',
      sync_attempted_at: new Date(Date.now() - 60000).toISOString()
    });

    const staleRecord = await getScreeningById(enqueued.id);
    assert.strictEqual(staleRecord.queue_status, 'syncing');

    // Confirm isRecordEligible identifies it as eligible for recovery
    assert.strictEqual(isRecordEligible(staleRecord), true, 'Stale syncing record is eligible for recovery');

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/api/patients/')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ patient_id: 'P-STALE-SYNCING', name: 'Stale Patient' })
        };
      }
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-STALE-RECOVERED', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-STALE-RECOVERED')
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings();
    assert.strictEqual(res.syncedCount, 1, 'Stale record was recovered and synced');

    const recovered = await getScreeningById(enqueued.id);
    assert.strictEqual(recovered.queue_status, 'synced');
    assert.strictEqual(recovered.server_screening_id, 'S-STALE-RECOVERED');
  });

  // Test 19: Retrying recoverable validation errors and auth errors when forceRetryFailed is true
  await test('Retrying recoverable validation errors and auth errors when forceRetryFailed is true', async () => {
    await clearAllScreenings();

    // 1. Recoverable validation error: patient ID was not found on backend (HTTP 400 Invalid patient_id)
    const recRecoverable = await enqueueScreening({
      patient_id: 'P-NEEDS-PATIENT',
      age: 50,
      gender: 'male',
      systolic_bp: 135
    });
    await updateScreening(recRecoverable.id, {
      queue_status: 'validation_error',
      syncStatus: 'validation_error',
      last_error: 'HTTP 400 Validation Error: Invalid patient_id',
      server_patient_id: null,
      retryable: false
    });

    // 2. Permanent validation error: invalid clinical values rejected by server schema
    const recPermanent = await enqueueScreening({
      patient_id: 'P-PERM-PATIENT',
      server_patient_id: 'P-PERM-PATIENT',
      age: 50,
      gender: 'male',
      systolic_bp: 999
    });
    await updateScreening(recPermanent.id, {
      queue_status: 'validation_error',
      syncStatus: 'validation_error',
      last_error: 'HTTP 422 Validation Error: systolic_bp exceeds physical limits',
      retryable: false
    });

    // 3. Auth error record
    const recAuth = await enqueueScreening({
      patient_id: 'P-AUTH-PATIENT',
      server_patient_id: 'P-AUTH-PATIENT',
      age: 40,
      systolic_bp: 120
    });
    await updateScreening(recAuth.id, {
      queue_status: 'auth_error',
      syncStatus: 'auth_error',
      last_error: 'HTTP 401: Unauthorized',
      retryable: false
    });

    const loadedRec = await getScreeningById(recRecoverable.id);
    const loadedPerm = await getScreeningById(recPermanent.id);
    const loadedAuth = await getScreeningById(recAuth.id);

    // Verify eligibility without forceRetryFailed: none are eligible
    assert.strictEqual(isRecordEligible(loadedRec, false), false);
    assert.strictEqual(isRecordEligible(loadedPerm, false), false);
    assert.strictEqual(isRecordEligible(loadedAuth, false), false);

    // Verify eligibility with forceRetryFailed: recoverable and auth (when authenticated) are eligible; permanent is not
    assert.strictEqual(isRecordEligible(loadedRec, true), true, 'Recoverable patient validation error is eligible with force retry');
    assert.strictEqual(isRecordEligible(loadedPerm, true), false, 'Permanent schema validation error is not eligible');
    assert.strictEqual(isRecordEligible(loadedAuth, true), true, 'Auth error is eligible with force retry when authenticated');

    let createdPatientCount = 0;
    let uploadedScreeningCount = 0;

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/api/patients/')) {
        return {
          ok: false,
          status: 404,
          headers: { get: () => 'application/json' },
          json: async () => ({ detail: 'Patient not found' })
        };
      }
      if (method === 'POST' && url.endsWith('/api/patients')) {
        createdPatientCount++;
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ patient_id: 'P-RECOVERED-01', name: 'Demo Patient' })
        };
      }
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        uploadedScreeningCount++;
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-RECOVERED-01', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-RECOVERED-01')
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(res.syncedCount, 2, 'Recoverable validation error and auth error both synced');
    assert.strictEqual(createdPatientCount, 1, 'Patient created once for recoverable patient issue');
    assert.strictEqual(uploadedScreeningCount, 2, 'Screenings uploaded for both retryable records');

    const syncedRec = await getScreeningById(recRecoverable.id);
    assert.strictEqual(syncedRec.queue_status, 'synced');
    assert.strictEqual(syncedRec.server_patient_id, 'P-RECOVERED-01');

    const permanentRec = await getScreeningById(recPermanent.id);
    assert.strictEqual(permanentRec.queue_status, 'validation_error', 'Permanent error remained untouched');
  });

  // Test 20: Prediction recovery for existing server screenings without duplicate upload
  await test('Prediction recovery for existing server screenings without duplicate upload or patient creation', async () => {
    await clearAllScreenings();

    const enqueued = await enqueueScreening({
      patient_id: 'P-PRED-EXISTING',
      server_patient_id: 'P-PRED-EXISTING',
      server_screening_id: 'S-EXISTING-99',
      age: 52,
      gender: 'female',
      systolic_bp: 140,
      diastolic_bp: 88,
      prediction: evaluateEdgeRisk({ age: 52, systolic_bp: 140, diastolic_bp: 88 }),
      prediction_source: 'edge',
      queue_status: 'synced',
      syncStatus: 'synced'
    });

    const existingRecord = await getScreeningById(enqueued.id);
    assert.strictEqual(isRecordEligible(existingRecord, true), true, 'Synced record lacking server prediction is eligible');

    let predictCalled = false;
    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (url.endsWith('/api/patients') && method === 'POST') {
        throw new Error('createPatient should NOT be called for existing screening');
      }
      if (url.endsWith('/api/screenings') && method === 'POST') {
        throw new Error('uploadScreening should NOT be called for existing screening');
      }
      if (method === 'POST' && url.includes('/api/screenings/S-EXISTING-99/predict')) {
        predictCalled = true;
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-EXISTING-99')
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(predictCalled, true, 'Prediction endpoint called directly');

    const updated = await getScreeningById(enqueued.id);
    assert.strictEqual(updated.queue_status, 'synced');
    assert.strictEqual(updated.prediction_source, 'server');
    assert.strictEqual(updated.prediction.meta.source, 'server');
    assert.strictEqual(updated.server_screening_id, 'S-EXISTING-99', 'Server screening ID unchanged');
  });

  // Test 21: Concurrent sync triggers queue follow-up execution without dropping retry requests
  await test('Concurrent sync triggers queue follow-up execution without dropping retry requests', async () => {
    await clearAllScreenings();

    const enqueued = await enqueueScreening({
      patient_id: 'P-CONCURRENT-Q',
      server_patient_id: 'P-CONCURRENT-Q',
      age: 44,
      systolic_bp: 124
    });

    let syncInvocations = 0;
    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/api/screenings')) {
        syncInvocations++;
        // Simulate delay so second call arrives while first is active
        await new Promise(r => setTimeout(r, 60));
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({ screening_id: 'S-CONCURRENT-Q', status: 'created' })
        };
      }
      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-CONCURRENT-Q')
        };
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    // First sync starts
    const sync1Promise = syncPendingScreenings();
    // Allow sync1 to enter active execution loop
    await new Promise(r => setTimeout(r, 10));

    // Second sync triggered concurrently
    const sync2Result = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(sync2Result.status, 'in_progress', 'Concurrent sync returned in_progress');
    assert.ok(sync2Result.message.includes('queued'), 'Concurrent sync queued follow-up execution');

    // Await first sync completion
    const sync1Result = await sync1Promise;
    assert.strictEqual(sync1Result.status, 'completed');

    // Wait for the follow-up queued execution to complete
    await new Promise(r => setTimeout(r, 120));

    const finalRecord = await getScreeningById(enqueued.id);
    assert.strictEqual(finalRecord.queue_status, 'synced');
    assert.strictEqual(finalRecord.server_screening_id, 'S-CONCURRENT-Q');
    assert.strictEqual(syncInvocations, 1, 'Screening uploaded exactly once despite concurrent triggers');
  });

  // Test 22: Step 6G: Offline screening for mock registry patient recovers identity and syncs
  await test('Step 6G: Offline screening for mock registry patient recovers identity and syncs', async () => {
    await clearAllScreenings();

    const mockRef = 'reg_b0428efde90a418aa32feff86db2420d';
    const txId = 'scr_tx_step6g_test1';

    const enqueued = await enqueueScreening({
      identity_reference: mockRef,
      patient_id: null,
      server_patient_id: null,
      client_transaction_id: txId,
      queue_status: 'identity_unresolved',
      identity_status: 'identity_unresolved',
      age: 45,
      gender: 'female',
      systolic_bp: 120,
      diastolic_bp: 80
    });

    let resolveCalled = false;
    let screeningUploadCalled = false;
    let receivedTxId = null;
    let receivedPatientId = null;

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      const body = options.body ? JSON.parse(options.body) : {};

      if (method === 'POST' && url.endsWith('/api/patients/resolve')) {
        resolveCalled = true;
        assert.strictEqual(body.identity_reference, mockRef);
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            patient_id: 'P-RESOLVED-101',
            name: 'Demo Patient',
            age: 45,
            gender: 'female'
          })
        };
      }

      if (method === 'POST' && url.endsWith('/api/screenings')) {
        screeningUploadCalled = true;
        receivedTxId = body.client_transaction_id;
        receivedPatientId = body.patient_id;
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({
            screening_id: 'S-STEP6G-101',
            status: 'created',
            client_transaction_id: body.client_transaction_id
          })
        };
      }

      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-STEP6G-101')
        };
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(res.syncedCount, 1, 'One screening successfully synced');
    assert.strictEqual(resolveCalled, true, 'POST /api/patients/resolve was called');
    assert.strictEqual(screeningUploadCalled, true, 'POST /api/screenings was called');
    assert.strictEqual(receivedTxId, txId, 'Correct client_transaction_id was sent');
    assert.strictEqual(receivedPatientId, 'P-RESOLVED-101', 'Correct resolved patient_id was sent');

    const finalRecord = await getScreeningById(enqueued.id);
    assert.strictEqual(finalRecord.queue_status, 'synced');
    assert.strictEqual(finalRecord.identity_status, 'resolved');
    assert.strictEqual(finalRecord.server_patient_id, 'P-RESOLVED-101');
    assert.strictEqual(finalRecord.server_screening_id, 'S-STEP6G-101');
  });

  // Test 23: Step 6G: Offline screening without mock registry ref remains unresolved and is never uploaded
  await test('Step 6G: Offline screening without mock registry ref remains unresolved and is never uploaded', async () => {
    await clearAllScreenings();

    const enqueued = await enqueueScreening({
      identity_reference: null,
      patient_id: null,
      server_patient_id: null,
      client_transaction_id: 'scr_tx_unresolved_no_ref',
      queue_status: 'identity_unresolved',
      identity_status: 'identity_unresolved',
      age: 45,
      gender: 'female'
    });

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      throw new Error(`Forbidden request during unresolved sync: ${method} ${url}`);
    };

    const res = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(res.syncedCount, 0, 'No screenings synced');

    const finalRecord = await getScreeningById(enqueued.id);
    assert.strictEqual(finalRecord.queue_status, 'identity_unresolved');
    assert.strictEqual(finalRecord.identity_status, 'identity_unresolved');
    assert.strictEqual(finalRecord.server_patient_id, null);
    assert.strictEqual(finalRecord.server_screening_id, null);
  });

  // Test 24: Step 6G: Idempotent client_transaction_id is preserved on upload and retries
  await test('Step 6G: Idempotent client_transaction_id is preserved on upload and retries', async () => {
    await clearAllScreenings();

    const stableTxId = 'scr_tx_stable_idempotent_123';
    const enqueued = await enqueueScreening({
      patient_id: 'P-RESOLVED-101',
      server_patient_id: 'P-RESOLVED-101',
      client_transaction_id: stableTxId,
      queue_status: 'pending',
      identity_status: 'resolved',
      age: 45,
      gender: 'female',
      systolic_bp: 120
    });

    const capturedTxIds = [];

    mockFetchHandler = async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      const body = options.body ? JSON.parse(options.body) : {};

      if (method === 'POST' && url.endsWith('/api/screenings')) {
        capturedTxIds.push(body.client_transaction_id);
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            screening_id: 'S-IDEMPOTENT-200',
            status: 'created',
            client_transaction_id: body.client_transaction_id
          })
        };
      }

      if (method === 'POST' && url.includes('/predict')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => mockPredictionPayload('S-IDEMPOTENT-200')
        };
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const res = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(res.syncedCount, 1);
    assert.strictEqual(capturedTxIds.length, 1);
    assert.strictEqual(capturedTxIds[0], stableTxId, 'Payload carried stable client_transaction_id');

    const finalRecord = await getScreeningById(enqueued.id);
    assert.strictEqual(finalRecord.queue_status, 'synced');
    assert.strictEqual(finalRecord.server_screening_id, 'S-IDEMPOTENT-200');
    assert.strictEqual(finalRecord.client_transaction_id, stableTxId);
  });

  console.log(`\nAll sync tests passed! Passed: ${passed}/${total}`);
}

runSyncTests().catch((err) => {
  console.error('Fatal error in sync test suite:', err);
  process.exit(1);
});
