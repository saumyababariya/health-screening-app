import 'fake-indexeddb/auto';
import assert from 'node:assert';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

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

import {
  enqueueScreening,
  getPendingScreenings,
  getScreeningById,
  clearAllScreenings,
  countUnsyncedScreenings,
  getQueueStats
} from '../src/services/storage.js';
import { login, logout, getAuthToken, setAuthToken } from '../src/services/auth.js';
import { syncPendingScreenings, triggerManualSync, isRecordEligible } from '../src/services/syncService.js';
import { getDashboardOverview, getDashboardPatients, getPatient, uploadScreening } from '../src/services/api.js';
import { verifyMockAadhaar } from '../src/services/aadhaar.js';

async function runScenarioTests() {
  console.log('=====================================================');
  console.log('   FULL END-TO-END REGRESSION TEST SUITE');
  console.log('=====================================================');

  // Clear existing state
  await clearAllScreenings();
  logout();

  // -----------------------------------------------------------------
  // SCENARIO 1: Normal Online Workflow
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO 1: Normal Online Workflow ---');
  // 1. Login as ASHA
  const ashaLogin = await login('asha001', 'asha123');
  assert.strictEqual(ashaLogin.success, true, 'ASHA login should succeed');
  assert.strictEqual(ashaLogin.user.role, 'ASHA', 'Role must be ASHA');
  const ashaToken = getAuthToken();
  assert.ok(ashaToken, 'ASHA token must be present');

  // 2. Identify / look up patient via mock Aadhaar
  const aadhaarRes = await verifyMockAadhaar('123456789012');
  assert.strictEqual(aadhaarRes.success, true, 'Aadhaar lookup should succeed');
  assert.strictEqual(aadhaarRes.data.patientId, 'P-1001', 'Should resolve mock patient ID');
  assert.strictEqual(aadhaarRes.data.patientName, 'Demo Patient');

  // 3. Submit screening online
  const onlineScreening = {
    patient_id: aadhaarRes.data.patientId,
    patientName: aadhaarRes.data.patientName,
    age: 45,
    gender: 'female',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'moderate',
    waist_circumference: 82.0,
    systolic_bp: 135.0,
    diastolic_bp: 88.0,
    blood_glucose: 132.0,
    height: 162.0,
    weight: 66.0,
    bmi: 25.15,
    family_history_diabetes: 'yes',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no',
    symptoms: 'fatigue',
    notes: 'Scenario 1 Online Test'
  };

  const enqueued1 = await enqueueScreening(onlineScreening);
  assert.ok(enqueued1.id, 'Must produce unique client ID');
  assert.strictEqual(enqueued1.queue_status, 'pending');

  // Synchronize with backend
  const syncRes1 = await syncPendingScreenings({ forceRetryFailed: true });
  assert.strictEqual(syncRes1.syncedCount, 1, 'Record should be synced successfully');

  const synced1 = await getScreeningById(enqueued1.id);
  assert.strictEqual(synced1.queue_status, 'synced', 'Queue status must be synced');
  assert.ok(synced1.server_patient_id, 'Server patient ID must be assigned');
  assert.ok(synced1.server_screening_id, 'Server screening ID must be assigned');
  assert.strictEqual(synced1.prediction_source, 'server', 'Server prediction must be authoritative');

  // Verify record in backend DB directly
  const serverPatient = await getPatient(synced1.server_patient_id, ashaToken);
  assert.strictEqual(serverPatient.patient_id, synced1.server_patient_id);
  console.log('✓ Scenario 1 passed: Normal online workflow verified');

  // -----------------------------------------------------------------
  // SCENARIO 2: Offline Workflow with Multiple Records & Refresh
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO 2: Offline Workflow with Multiple Records ---');
  await clearAllScreenings();

  // 1. Disconnect network
  globalThis.navigator.onLine = false;

  // 2. Submit multiple screening records while offline
  const recordA = await enqueueScreening({
    patient_id: 'P-1001',
    patientName: 'Demo Patient',
    age: 45,
    gender: 'female',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'moderate',
    waist_circumference: 80.0,
    systolic_bp: 130.0,
    diastolic_bp: 85.0,
    blood_glucose: 120.0,
    height: 162.0,
    weight: 65.0,
    bmi: 24.76,
    family_history_diabetes: 'yes',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no'
  });

  const recordB = await enqueueScreening({
    patient_id: 'P-1044',
    patientName: 'Sunita Sharma',
    age: 52,
    gender: 'female',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'low',
    waist_circumference: 88.0,
    systolic_bp: 145.0,
    diastolic_bp: 95.0,
    blood_glucose: 180.0,
    height: 158.0,
    weight: 70.0,
    bmi: 28.04,
    family_history_diabetes: 'yes',
    family_history_hypertension: 'yes',
    family_history_heart_disease: 'no',
    prev_diabetes: 'yes',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no'
  });

  const recordC_pediatric = await enqueueScreening({
    patient_id: 'P-PEDIATRIC-1',
    patientName: 'Young Teen',
    age: 14,
    gender: 'female',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'high',
    waist_circumference: 65.0,
    systolic_bp: 110.0,
    diastolic_bp: 70.0,
    blood_glucose: 90.0,
    height: 150.0,
    weight: 45.0,
    bmi: 20.0,
    family_history_diabetes: 'no',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no',
    prediction_eligible: false
  });

  // 3. Verify distinct IDs & no overwrites
  assert.notStrictEqual(recordA.id, recordB.id);
  assert.notStrictEqual(recordB.id, recordC_pediatric.id);

  // 4. Simulate browser refresh by fetching from storage
  const persistedList = await getPendingScreenings();
  assert.strictEqual(persistedList.length, 3, 'All 3 records must persist after refresh');

  const countBefore = await countUnsyncedScreenings();
  assert.strictEqual(countBefore, 3, 'Pending unsynced count must equal 3');

  // Attempt sync while offline -> should abort cleanly
  const offlineAttempt = await syncPendingScreenings();
  assert.strictEqual(offlineAttempt.status, 'offline', 'Sync should abort while offline');

  // 5. Restore network connectivity
  globalThis.navigator.onLine = true;

  // 6. Synchronize pending records
  const syncRes2 = await syncPendingScreenings({ forceRetryFailed: true });
  assert.strictEqual(syncRes2.syncedCount, 3, 'All 3 records should be successfully synced');

  // 7. Verify queue status and pending count
  const countAfter = await countUnsyncedScreenings();
  assert.strictEqual(countAfter, 0, 'Unsynced count must now be 0');

  const statsAfter = await getQueueStats();
  assert.strictEqual(statsAfter.synced, 3, 'All 3 must be marked synced');
  assert.strictEqual(statsAfter.pending, 0);

  // 8. Verify pediatric screening is marked synced and permanently ineligible for re-sync
  const syncedPediatric = await getScreeningById(recordC_pediatric.id);
  assert.strictEqual(syncedPediatric.queue_status, 'synced');
  assert.strictEqual(isRecordEligible(syncedPediatric, false), false, 'Synced pediatric screening must NOT be re-synced');
  console.log('✓ Scenario 2 passed: Offline workflow, persistence, and sync verified');

  // -----------------------------------------------------------------
  // SCENARIO 3: Authentication Expiration & Retention
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO 3: Authentication Expiration & Recovery ---');
  await clearAllScreenings();

  // 1. Create a pending record
  const recordAuth = await enqueueScreening({
    patient_id: 'P-AUTH-TEST',
    patientName: 'Auth Expiry Patient',
    age: 50,
    gender: 'male',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'moderate',
    waist_circumference: 85.0,
    systolic_bp: 138.0,
    diastolic_bp: 88.0,
    blood_glucose: 125.0,
    height: 168.0,
    weight: 72.0,
    bmi: 25.51,
    family_history_diabetes: 'no',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no'
  });

  // 2. Simulate expired / invalid JWT
  setAuthToken('invalid.or.expired.jwt.token');

  // 3. Attempt sync with invalid token
  const syncExpiredRes = await syncPendingScreenings({ forceRetryFailed: true });
  assert.strictEqual(syncExpiredRes.failedCount, 1, 'Sync must report failure with invalid token');

  // 4. Verify record is retained and NOT discarded
  const retainedRecord = await getScreeningById(recordAuth.id);
  assert.ok(retainedRecord, 'Record must be retained in queue');
  assert.strictEqual(retainedRecord.queue_status, 'auth_error', 'Status must be auth_error');
  assert.ok(retainedRecord.last_error.includes('401'), 'Error message must reflect 401 Unauthorized');

  // 5. Reauthenticate with valid ASHA credentials
  const reauth = await login('asha001', 'asha123');
  assert.strictEqual(reauth.success, true, 'Reauthentication must succeed');

  // 6. Retry synchronization
  const retryRes = await triggerManualSync(true);
  assert.strictEqual(retryRes.syncedCount, 1, 'Previously auth-failed record must successfully sync after re-login');

  const finalRecord = await getScreeningById(recordAuth.id);
  assert.strictEqual(finalRecord.queue_status, 'synced', 'Record must now be marked synced');
  console.log('✓ Scenario 3 passed: Auth expiration, retention, and re-login recovery verified');

  // -----------------------------------------------------------------
  // SCENARIO 4: Supervisor Workflow & RBAC
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO 4: Supervisor Workflow & RBAC ---');
  // 1. Login as Supervisor
  logout();
  const supLogin = await login('supervisor001', 'supervisor123');
  assert.strictEqual(supLogin.success, true, 'Supervisor login must succeed');
  assert.strictEqual(supLogin.user.role, 'SUPERVISOR', 'Role must be SUPERVISOR');
  const supToken = getAuthToken();

  // 2. Verify Supervisor CAN access supervisor endpoints
  const overview = await getDashboardOverview(supToken);
  assert.ok(typeof overview.patients_screened === 'number', 'Overview must return patients_screened');
  assert.ok(typeof overview.high_screening_risk === 'number', 'Overview must return high_screening_risk');

  const patientsList = await getDashboardPatients({ limit: 10 }, supToken);
  assert.ok(Array.isArray(patientsList.patients), 'Patients list must be array');
  assert.ok(typeof patientsList.total === 'number', 'Total patients must be number');

  // 3. Verify Supervisor CANNOT submit ASHA screenings
  let supSubmitFailed = false;
  try {
    await uploadScreening({
      patient_id: 'P-DENIED',
      age: 40,
      gender: 'female',
      smoking_history: 'never',
      alcohol_use: 'never',
      physical_activity: 'moderate',
      waist_circumference: 80.0,
      systolic_bp: 120.0,
      diastolic_bp: 80.0,
      blood_glucose: 100.0,
      height: 160.0,
      weight: 60.0,
      bmi: 23.4,
      family_history_diabetes: 'no',
      family_history_hypertension: 'no',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no'
    }, supToken);
  } catch (err) {
    supSubmitFailed = true;
    assert.strictEqual(err.status, 403, 'Supervisor submitting screening must receive 403 Forbidden');
  }
  assert.strictEqual(supSubmitFailed, true, 'Supervisor must be blocked from creating screenings');

  // 4. Verify ASHA user CANNOT access supervisor endpoints
  logout();
  await login('asha001', 'asha123');
  const freshAshaToken = getAuthToken();

  let ashaBlockedOverview = false;
  try {
    await getDashboardOverview(freshAshaToken);
  } catch (err) {
    ashaBlockedOverview = true;
    assert.strictEqual(err.status, 403, 'ASHA accessing supervisor dashboard overview must receive 403 Forbidden');
  }
  assert.strictEqual(ashaBlockedOverview, true, 'ASHA worker must be blocked from supervisor overview');

  let ashaBlockedPatients = false;
  try {
    await getDashboardPatients({ limit: 5 }, freshAshaToken);
  } catch (err) {
    ashaBlockedPatients = true;
    assert.strictEqual(err.status, 403, 'ASHA accessing supervisor patients endpoint must receive 403 Forbidden');
  }
  assert.strictEqual(ashaBlockedPatients, true, 'ASHA worker must be blocked from supervisor patients list');

  console.log('✓ Scenario 4 passed: Supervisor workflow, RBAC boundaries, and API protection verified');

  console.log('\n=====================================================');
  console.log('   ALL 4 SCENARIOS PASSED WITH 100% SUCCESS!');
  console.log('=====================================================');
}

runScenarioTests().catch((err) => {
  console.error('\n✗ Regression test suite failure:', err);
  process.exit(1);
});
