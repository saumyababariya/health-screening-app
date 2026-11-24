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
  countUnsyncedScreenings
} from '../src/services/storage.js';
import { login, logout, getAuthToken, setAuthToken } from '../src/services/auth.js';
import { syncPendingScreenings, triggerManualSync, PATIENT_MAP_STORAGE_KEY } from '../src/services/syncService.js';
import { getDashboardOverview, getDashboardPatients, getPatient, uploadScreening } from '../src/services/api.js';
import { verifyMockAadhaar } from '../src/services/aadhaar.js';
import { addPatientVisit, getPatientHistory } from '../src/services/patientHistory.js';

async function runScenarioTests() {
  console.log('===================================================================');
  console.log('   FULL END-TO-END PROJECT AUDIT & REGRESSION TEST SUITE (A - G)   ');
  console.log('===================================================================');

  // Clear existing queue and session
  await clearAllScreenings();
  logout();
  localStorage.clear();

  // -----------------------------------------------------------------
  // SCENARIO A: Online Screening Workflow
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO A: Online Screening ---');
  // 1. Log in as ASHA
  const ashaLogin = await login('asha001', 'asha123');
  assert.strictEqual(ashaLogin.success, true, 'ASHA login should succeed');
  assert.strictEqual(ashaLogin.user.role, 'ASHA', 'Role must be ASHA');
  const ashaToken = getAuthToken();
  assert.ok(ashaToken, 'ASHA token must be present');

  // 2. Mock Aadhaar lookup (zero Aadhaar stored in DB / queue)
  const aadhaarRes = await verifyMockAadhaar('123456789012');
  assert.strictEqual(aadhaarRes.success, true, 'Aadhaar lookup should succeed');
  assert.strictEqual(aadhaarRes.data.patientId, 'P-1001', 'Should resolve mock patient ID');
  assert.strictEqual(aadhaarRes.data.patientName, 'Demo Patient');

  // 3. Create screening while online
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
    notes: 'Scenario A Online Test'
  };

  const enqueuedA = await enqueueScreening(onlineScreening);
  assert.ok(enqueuedA.id, 'Must produce unique client ID');
  assert.strictEqual(enqueuedA.queue_status, 'pending');

  // Synchronize with backend
  const syncResA = await syncPendingScreenings({ forceRetryFailed: true });
  assert.strictEqual(syncResA.syncedCount, 1, 'Online record must sync successfully');

  // Verify stored in IndexedDB as synced with server IDs
  const syncedA = await getScreeningById(enqueuedA.id);
  assert.strictEqual(syncedA.queue_status, 'synced', 'Queue status must be synced');
  assert.ok(syncedA.server_patient_id, 'Server patient ID must be assigned');
  assert.ok(syncedA.server_screening_id, 'Server screening ID must be assigned');
  assert.strictEqual(syncedA.prediction_source, 'server', 'Server prediction must be authoritative');

  // Verify reached FastAPI backend & SQLite
  const serverPatientA = await getPatient(syncedA.server_patient_id, ashaToken);
  assert.strictEqual(serverPatientA.patient_id, syncedA.server_patient_id);

  // Verify Supervisor Dashboard reflects the new screening
  logout();
  const supLoginA = await login('supervisor001', 'supervisor123');
  assert.strictEqual(supLoginA.success, true, 'Supervisor login must succeed');
  const supTokenA = getAuthToken();
  const overviewA = await getDashboardOverview(supTokenA);
  assert.ok(overviewA.patients_screened >= 1, 'Supervisor overview must reflect screened patients');

  // Confirm no unnecessary pending record remains
  const pendingA = await countUnsyncedScreenings();
  assert.strictEqual(pendingA, 0, 'No pending records must remain');
  console.log('✓ Scenario A passed: Online screening persisted, predicted, and dashboard updated.');

  // -----------------------------------------------------------------
  // SCENARIO B: Offline Screening & Persistence Across Refresh
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO B: Offline Screening ---');
  await clearAllScreenings();
  logout();
  await login('asha001', 'asha123');

  // 1. Disable network connectivity
  globalThis.navigator.onLine = false;

  // 2. Submit adult screening and under-18 pediatric screening
  const recordB_Adult = await enqueueScreening({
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
  assert.ok(recordB_Adult.id, 'Adult record must be enqueued');

  const recordB_Pediatric = await enqueueScreening({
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

  // Verify stored in IndexedDB with pending status
  const pendingListB = await getPendingScreenings();
  assert.strictEqual(pendingListB.length, 2, 'Two records must be queued in IndexedDB');
  assert.strictEqual(await countUnsyncedScreenings(), 2, 'Pending count must be 2');

  // Simulate offline sync attempt -> must abort cleanly
  const offlineAttemptB = await syncPendingScreenings();
  assert.strictEqual(offlineAttemptB.status, 'offline', 'Sync must abort while offline');

  // 3. Simulate browser refresh while offline (records still in storage)
  const refreshedListB = await getPendingScreenings();
  assert.strictEqual(refreshedListB.length, 2, 'Records must persist across refresh');

  // 4. Restore connectivity
  globalThis.navigator.onLine = true;

  // 5. Synchronize
  const syncResB = await triggerManualSync(true);
  assert.strictEqual(syncResB.syncedCount, 2, 'Both offline records must sync successfully');
  assert.strictEqual(await countUnsyncedScreenings(), 0, 'Pending count must become 0');

  // Verify pediatric screening skipped ML prediction
  const syncedPediatricB = await getScreeningById(recordB_Pediatric.id);
  assert.strictEqual(syncedPediatricB.queue_status, 'synced');
  assert.strictEqual(syncedPediatricB.prediction_source, null, 'Pediatric screening must not have server prediction');
  console.log('✓ Scenario B passed: Offline screening, persistence across refresh, and sync verified.');

  // -----------------------------------------------------------------
  // SCENARIO C: Logout and Re-login Recovery
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO C: Logout and Re-login ---');
  await clearAllScreenings();
  logout();
  await login('asha001', 'asha123');

  // 1. Create screening while offline
  globalThis.navigator.onLine = false;
  const recordC = await enqueueScreening({
    patient_id: 'P-LOGOUT-TEST',
    patientName: 'Logout Test Patient',
    age: 40,
    gender: 'female',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'moderate',
    waist_circumference: 78.0,
    systolic_bp: 122.0,
    diastolic_bp: 80.0,
    blood_glucose: 110.0,
    height: 160.0,
    weight: 58.0,
    bmi: 22.66,
    family_history_diabetes: 'no',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no'
  });
  assert.ok(recordC.id, 'Logout test record must be enqueued');
  logout();
  assert.strictEqual(getAuthToken(), null, 'Auth token must be cleared on logout');

  // 3. Verify pending screening is retained in IndexedDB
  const retainedAfterLogout = await getPendingScreenings();
  assert.strictEqual(retainedAfterLogout.length, 1, 'Pending screening must survive logout');

  // 4. Log in again as ASHA
  const reLoginC = await login('asha001', 'asha123');
  assert.strictEqual(reLoginC.success, true, 'Re-login should succeed');
  const freshTokenC = getAuthToken();
  assert.ok(freshTokenC, 'Fresh auth token must be available');

  // 5. Restore connectivity & sync
  globalThis.navigator.onLine = true;
  const syncResC = await triggerManualSync(true);
  assert.strictEqual(syncResC.syncedCount, 1, 'Pending record must upload successfully with fresh token');
  assert.strictEqual(await countUnsyncedScreenings(), 0, 'Queue must be cleared after confirmation');
  console.log('✓ Scenario C passed: Pending queue survives logout and syncs with fresh token on re-login.');

  // -----------------------------------------------------------------
  // SCENARIO D: Authentication Expiry & Recovery
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO D: Authentication Expiry ---');
  await clearAllScreenings();

  // 1. Enqueue screening
  const recordD = await enqueueScreening({
    patient_id: 'P-EXPIRE-TEST',
    patientName: 'Expiry Test Patient',
    age: 48,
    gender: 'male',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'moderate',
    waist_circumference: 84.0,
    systolic_bp: 130.0,
    diastolic_bp: 82.0,
    blood_glucose: 115.0,
    height: 170.0,
    weight: 70.0,
    bmi: 24.22,
    family_history_diabetes: 'no',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no'
  });
  assert.ok(recordD.id, 'Expiry test record must be enqueued');

  // 2. Simulate expired / invalid JWT
  setAuthToken('expired.jwt.token.simulation');

  // 3. Attempt synchronization
  const syncExpiredD = await syncPendingScreenings({ forceRetryFailed: true });
  assert.strictEqual(syncExpiredD.failedCount, 1, 'Sync must report failure with expired token');

  // 4. Verify record retained and marked auth_error
  const retainedD = await getScreeningById(recordD.id);
  assert.ok(retainedD, 'Record must remain in storage');
  assert.strictEqual(retainedD.queue_status, 'auth_error', 'Status must transition to auth_error');
  assert.ok(retainedD.last_error.includes('401'), 'Error must reflect HTTP 401 Unauthorized');

  // 5. Re-authenticate
  const reauthD = await login('asha001', 'asha123');
  assert.strictEqual(reauthD.success, true);

  // 6. Retry sync
  const retryResD = await triggerManualSync(true);
  assert.strictEqual(retryResD.syncedCount, 1, 'Previously auth-failed record must sync after re-login');

  const finalD = await getScreeningById(recordD.id);
  assert.strictEqual(finalD.queue_status, 'synced', 'Record status must become synced');
  assert.strictEqual(await countUnsyncedScreenings(), 0);
  console.log('✓ Scenario D passed: Auth failure preserved safely in queue and recovered upon re-login.');

  // -----------------------------------------------------------------
  // SCENARIO E: Duplicate Prevention
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO E: Duplicate Prevention ---');
  // Attempt sync again when all records are already synced
  const duplicateSync = await syncPendingScreenings({ forceRetryFailed: true });
  assert.strictEqual(duplicateSync.syncedCount, 0, 'Already synced records must not be uploaded again');

  // Test in-flight concurrency lock: simulate simultaneous sync triggers
  const recordE = await enqueueScreening({
    patient_id: 'P-CONCURRENT-TEST',
    patientName: 'Concurrent Test Patient',
    age: 38,
    gender: 'female',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'moderate',
    waist_circumference: 75.0,
    systolic_bp: 118.0,
    diastolic_bp: 78.0,
    blood_glucose: 105.0,
    height: 155.0,
    weight: 54.0,
    bmi: 22.48,
    family_history_diabetes: 'no',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no'
  });
  assert.ok(recordE.id, 'Concurrent test record must be enqueued');

  const [call1, call2] = await Promise.all([
    syncPendingScreenings({ forceRetryFailed: true }),
    syncPendingScreenings({ forceRetryFailed: true })
  ]);

  // One handles the active sync or follow-up, total synced must be exactly 1
  const totalSynced = (call1.syncedCount || 0) + (call2.syncedCount || 0);
  assert.strictEqual(totalSynced, 1, 'Only one upload must occur despite concurrent sync calls');
  assert.strictEqual(await countUnsyncedScreenings(), 0);
  console.log('✓ Scenario E passed: In-flight locking and status guards prevent duplicate uploads.');

  // -----------------------------------------------------------------
  // SCENARIO F: Supervisor RBAC Enforcement
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO F: Supervisor RBAC ---');
  logout();
  const supLoginF = await login('supervisor001', 'supervisor123');
  assert.strictEqual(supLoginF.success, true);
  assert.strictEqual(supLoginF.user.role, 'SUPERVISOR');
  const supTokenF = getAuthToken();

  // Supervisor can access analytics
  const overviewF = await getDashboardOverview(supTokenF);
  assert.ok(typeof overviewF.patients_screened === 'number');
  const patientsF = await getDashboardPatients({ limit: 10 }, supTokenF);
  assert.ok(Array.isArray(patientsF.patients));

  // Supervisor CANNOT submit ASHA screening
  let supSubmitBlocked = false;
  try {
    await uploadScreening({
      patient_id: 'P-BLOCKED',
      age: 42,
      gender: 'male',
      smoking_history: 'never',
      alcohol_use: 'never',
      physical_activity: 'moderate',
      waist_circumference: 80.0,
      systolic_bp: 120.0,
      diastolic_bp: 80.0,
      blood_glucose: 100.0,
      height: 165.0,
      weight: 65.0,
      bmi: 23.88,
      family_history_diabetes: 'no',
      family_history_hypertension: 'no',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no'
    }, supTokenF);
  } catch (err) {
    supSubmitBlocked = true;
    assert.strictEqual(err.status, 403, 'Supervisor submitting screening must receive 403 Forbidden');
  }
  assert.strictEqual(supSubmitBlocked, true, 'Supervisor must be blocked from screening submission');

  // ASHA CANNOT access supervisor endpoints
  logout();
  await login('asha001', 'asha123');
  const ashaTokenF = getAuthToken();

  let ashaOverviewBlocked = false;
  try {
    await getDashboardOverview(ashaTokenF);
  } catch (err) {
    ashaOverviewBlocked = true;
    assert.strictEqual(err.status, 403, 'ASHA accessing supervisor dashboard must receive 403 Forbidden');
  }
  assert.strictEqual(ashaOverviewBlocked, true, 'ASHA worker must be blocked from supervisor overview');
  console.log('✓ Scenario F passed: Strict RBAC boundaries verified between ASHA and Supervisor.');

  // -----------------------------------------------------------------
  // SCENARIO G: Patient History and Persistent Identification
  // -----------------------------------------------------------------
  console.log('\n--- SCENARIO G: Patient History & Identification ---');
  // Patient 'P-1001' already screened in Scenario A. Now screening again.
  const recordG_Visit2 = await enqueueScreening({
    patient_id: 'P-1001',
    patientName: 'Demo Patient',
    age: 45,
    gender: 'female',
    smoking_history: 'never',
    alcohol_use: 'never',
    physical_activity: 'moderate',
    waist_circumference: 83.0,
    systolic_bp: 140.0,
    diastolic_bp: 90.0,
    blood_glucose: 145.0,
    height: 162.0,
    weight: 67.0,
    bmi: 25.53,
    family_history_diabetes: 'yes',
    family_history_hypertension: 'no',
    family_history_heart_disease: 'no',
    prev_diabetes: 'no',
    prev_hypertension: 'no',
    prev_cvd: 'no',
    on_bp_medication: 'no',
    notes: 'Follow-up visit 2'
  });

  // Verify persistent map exists in localStorage
  const rawMap = localStorage.getItem(PATIENT_MAP_STORAGE_KEY);
  assert.ok(rawMap, 'Persistent patient map must exist in localStorage');
  const parsedMap = JSON.parse(rawMap);
  assert.ok(parsedMap['P-1001'], 'Patient P-1001 must have a mapped server ID');
  const expectedServerPid = parsedMap['P-1001'];

  // Sync follow-up visit
  const syncResG = await triggerManualSync(true);
  assert.strictEqual(syncResG.syncedCount, 1);

  const syncedG = await getScreeningById(recordG_Visit2.id);
  assert.strictEqual(syncedG.queue_status, 'synced');
  assert.strictEqual(syncedG.server_patient_id, expectedServerPid, 'Must reuse the exact same server patient ID');

  // Verify longitudinal patient history
  addPatientVisit(expectedServerPid, syncedG, syncedG.prediction);
  const history = getPatientHistory(expectedServerPid);
  assert.ok(history.length >= 1, 'Longitudinal patient history must record visits');
  console.log('✓ Scenario G passed: Patient ID mapped persistently across sessions; duplicate patients prevented.');

  console.log('\n===================================================================');
  console.log('   ALL 7 SCENARIOS (A - G) PASSED WITH 100% SUCCESS!              ');
  console.log('===================================================================');
}

runScenarioTests().catch((err) => {
  console.error('\n✗ Regression test suite failure:', err);
  process.exit(1);
});
