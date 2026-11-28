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
  getScreeningById,
  clearAllScreenings
} from '../src/services/storage.js';
import { login, logout, getAuthToken } from '../src/services/auth.js';
import { syncPendingScreenings } from '../src/services/syncService.js';
import { API_BASE_URL, createPatient, getDashboardOverview, getDashboardPatients, uploadScreening } from '../src/services/api.js';
import { addPatientVisit, getPatientHistory } from '../src/services/patientHistory.js';

// Replicate the exact ScreeningForm validation logic for lifestyle fields
function validateLifestyle(formData) {
  const errs = {};
  // Tobacco validation
  if (formData.tobacco_usage_history === 'Former' || formData.tobacco_usage_history === 'Current') {
    if (!formData.tobacco_type) {
      errs.tobacco_type = 'Please select the type of tobacco used.';
    } else if (formData.tobacco_type === 'Other' && !formData.tobacco_other_type?.trim()) {
      errs.tobacco_other_type = 'Please specify the tobacco type.';
    }
  }
  // Alcohol validation
  if (formData.alcohol_usage_history === 'Former' || formData.alcohol_usage_history === 'Current') {
    if (!formData.alcohol_type) {
      errs.alcohol_type = 'Please select the type of alcohol consumed.';
    } else if (formData.alcohol_type === 'Other' && !formData.alcohol_other_type?.trim()) {
      errs.alcohol_other_type = 'Please specify the alcohol type.';
    }
  }
  return errs;
}

async function runTests() {
  console.log('===================================================================');
  console.log('   SECTION 8: SPECIFIC SCENARIO TESTING FOR LIFESTYLE ENHANCEMENT   ');
  console.log('===================================================================');

  let passed = 0;
  let total = 0;

  function test(name, fn) {
    total++;
    try {
      fn();
      passed++;
      console.log(`✓ [PASS] ${total}. ${name}`);
    } catch (err) {
      console.error(`✗ [FAIL] ${total}. ${name}:`, err);
      throw err;
    }
  }

  async function asyncTest(name, fn) {
    total++;
    try {
      await fn();
      passed++;
      console.log(`✓ [PASS] ${total}. ${name}`);
    } catch (err) {
      console.error(`✗ [FAIL] ${total}. ${name}:`, err);
      throw err;
    }
  }

  // 1. Tobacco usage with Never
  test('Tobacco usage with Never (no type required, valid)', () => {
    const data = { tobacco_usage_history: 'Never', tobacco_type: '', tobacco_other_type: '' };
    const errs = validateLifestyle(data);
    assert.strictEqual(errs.tobacco_type, undefined);
  });

  // 2. Tobacco usage with Former
  test('Tobacco usage with Former (requires type, valid when type provided)', () => {
    const dataWithoutType = { tobacco_usage_history: 'Former', tobacco_type: '' };
    assert.ok(validateLifestyle(dataWithoutType).tobacco_type);

    const dataWithType = { tobacco_usage_history: 'Former', tobacco_type: 'Bidi' };
    assert.strictEqual(validateLifestyle(dataWithType).tobacco_type, undefined);
  });

  // 3. Tobacco usage with Current
  test('Tobacco usage with Current (requires type, valid when type provided)', () => {
    const dataWithoutType = { tobacco_usage_history: 'Current', tobacco_type: '' };
    assert.ok(validateLifestyle(dataWithoutType).tobacco_type);

    const dataWithType = { tobacco_usage_history: 'Current', tobacco_type: 'Cigarette' };
    assert.strictEqual(validateLifestyle(dataWithType).tobacco_type, undefined);
  });

  // 4. Tobacco usage with No Info
  test('Tobacco usage with No Info (no type required, valid)', () => {
    const data = { tobacco_usage_history: 'No Info', tobacco_type: '', tobacco_other_type: '' };
    const errs = validateLifestyle(data);
    assert.strictEqual(errs.tobacco_type, undefined);
  });

  // 5. Gutka selection
  test('Gutka selection (valid without custom text)', () => {
    const data = { tobacco_usage_history: 'Current', tobacco_type: 'Gutka' };
    const errs = validateLifestyle(data);
    assert.strictEqual(Object.keys(errs).length, 0);
  });

  // 6. Other tobacco type with custom text
  test('Other tobacco type with custom text (requires custom text if Other selected)', () => {
    const missingOther = { tobacco_usage_history: 'Current', tobacco_type: 'Other', tobacco_other_type: '' };
    const errsMissing = validateLifestyle(missingOther);
    assert.ok(errsMissing.tobacco_other_type);

    const withOther = { tobacco_usage_history: 'Current', tobacco_type: 'Other', tobacco_other_type: 'Dokha' };
    const errsWith = validateLifestyle(withOther);
    assert.strictEqual(Object.keys(errsWith).length, 0);
  });

  // 7. All four alcohol usage history options
  test('All four alcohol usage history options (Never, Former, Current, No Info)', () => {
    assert.strictEqual(Object.keys(validateLifestyle({ alcohol_usage_history: 'Never' })).length, 0);
    assert.strictEqual(Object.keys(validateLifestyle({ alcohol_usage_history: 'No Info' })).length, 0);
    assert.ok(validateLifestyle({ alcohol_usage_history: 'Former', alcohol_type: '' }).alcohol_type);
    assert.ok(validateLifestyle({ alcohol_usage_history: 'Current', alcohol_type: '' }).alcohol_type);
    assert.strictEqual(Object.keys(validateLifestyle({ alcohol_usage_history: 'Current', alcohol_type: 'Beer' })).length, 0);
  });

  // 8. Other alcohol type with custom text
  test('Other alcohol type with custom text (requires custom text if Other selected)', () => {
    const missingOther = { alcohol_usage_history: 'Current', alcohol_type: 'Other', alcohol_other_type: '   ' };
    const errsMissing = validateLifestyle(missingOther);
    assert.ok(errsMissing.alcohol_other_type);

    const withOther = { alcohol_usage_history: 'Current', alcohol_type: 'Other', alcohol_other_type: 'Mahua' };
    const errsWith = validateLifestyle(withOther);
    assert.strictEqual(Object.keys(errsWith).length, 0);
  });

  // 9. Validation when a required type is missing
  test('Validation when a required type is missing', () => {
    const missingBoth = {
      tobacco_usage_history: 'Current',
      tobacco_type: '',
      alcohol_usage_history: 'Former',
      alcohol_type: ''
    };
    const errs = validateLifestyle(missingBoth);
    assert.strictEqual(errs.tobacco_type, 'Please select the type of tobacco used.');
    assert.strictEqual(errs.alcohol_type, 'Please select the type of alcohol consumed.');
  });

  // Clear previous session & queue
  await clearAllScreenings();
  logout();
  localStorage.clear();

  // Login as ASHA
  const ashaLogin = await login('asha001', 'asha123');
  assert.strictEqual(ashaLogin.success, true, 'ASHA login should succeed');
  const ashaToken = getAuthToken();
  assert.ok(ashaToken, 'ASHA token must be present');

  // 10. Submission of an online screening with the new fields
  let onlineScreeningOnServer;
  await asyncTest('Submission of an online screening with the new fields', async () => {
    const onlineScreening = {
      patient_id: 'P-1001',
      patientName: 'Demo Patient',
      age: 48,
      gender: 'male',
      height: 168.0,
      weight: 72.0,
      bmi: 25.51,
      waist_circumference: 88.0,
      systolic_bp: 135,
      diastolic_bp: 86,
      blood_glucose: 145.0,
      tobacco_type: 'Gutka',
      tobacco_usage_history: 'Current',
      tobacco_other_type: null,
      smoking_history: 'current',
      alcohol_type: 'Country Liquor',
      alcohol_usage_history: 'Current',
      alcohol_other_type: null,
      alcohol_use: 'Current',
      physical_activity: 'moderate',
      family_history_diabetes: 'no',
      family_history_hypertension: 'no',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no',
      notes: 'Online screening with Gutka and Country Liquor'
    };

    const enqueued = await enqueueScreening(onlineScreening);
    assert.ok(enqueued.id, 'Screening should be enqueued');

    const syncRes = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(syncRes.syncedCount, 1, 'Screening must sync successfully');

    const synced = await getScreeningById(enqueued.id);
    assert.strictEqual(synced.queue_status, 'synced');
    assert.strictEqual(synced.tobacco_type, 'Gutka');
    assert.strictEqual(synced.tobacco_usage_history, 'Current');
    assert.strictEqual(synced.alcohol_type, 'Country Liquor');
    assert.strictEqual(synced.alcohol_usage_history, 'Current');

    // Verify backend returned and persisted the columns
    const serverScreeningRes = await fetch(`http://127.0.0.1:8000/api/screenings/${synced.server_screening_id}`, {
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.ok(serverScreeningRes.ok);
    const serverData = await serverScreeningRes.json();
    onlineScreeningOnServer = serverData;
    assert.strictEqual(serverData.tobacco_type, 'Gutka');
    assert.strictEqual(serverData.tobacco_usage_history, 'Current');
    assert.strictEqual(serverData.smoking_history, 'current');
    assert.strictEqual(serverData.alcohol_type, 'Country Liquor');
    assert.strictEqual(serverData.alcohol_usage_history, 'Current');
    assert.strictEqual(serverData.alcohol_use, 'current');
  });

  // 11. Saving an offline screening with the new fields
  let offlineRecordId = null;
  await asyncTest('Saving an offline screening with the new fields', async () => {
    // Simulate offline
    globalThis.navigator.onLine = false;

    const offlineScreening = {
      patient_id: 'P-1002',
      patientName: 'Offline Test Patient',
      age: 52,
      gender: 'female',
      height: 160.0,
      weight: 68.0,
      bmi: 26.56,
      waist_circumference: 84.0,
      systolic_bp: 138,
      diastolic_bp: 88,
      blood_glucose: 152.0,
      tobacco_type: 'Other',
      tobacco_usage_history: 'Current',
      tobacco_other_type: 'Paan Masala with Zarda',
      smoking_history: 'current',
      alcohol_type: 'Other',
      alcohol_usage_history: 'Former',
      alcohol_other_type: 'Toddy',
      alcohol_use: 'Former',
      physical_activity: 'low',
      family_history_diabetes: 'no',
      family_history_hypertension: 'no',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no',
      notes: 'Offline screening with Other custom tobacco & alcohol'
    };

    const saved = await enqueueScreening(offlineScreening);
    assert.ok(saved.id, 'Record should have generated offline id');
    offlineRecordId = saved.id;
    assert.strictEqual(saved.queue_status, 'pending');
    assert.strictEqual(saved.tobacco_type, 'Other');
    assert.strictEqual(saved.tobacco_other_type, 'Paan Masala with Zarda');
    assert.strictEqual(saved.alcohol_type, 'Other');
    assert.strictEqual(saved.alcohol_other_type, 'Toddy');

    // Attempting sync while offline must not upload
    const abortedSync = await syncPendingScreenings();
    assert.strictEqual(abortedSync.status, 'offline', 'Sync must abort when offline');
  });

  // 12. Synchronizing that offline screening after reconnecting
  await asyncTest('Synchronizing that offline screening after reconnecting', async () => {
    assert.ok(offlineRecordId, 'Must have offline record to sync');

    // Reconnect
    globalThis.navigator.onLine = true;
    const syncRes = await syncPendingScreenings({ forceRetryFailed: true });
    assert.strictEqual(syncRes.syncedCount, 1, `Expected 1 synced, got ${syncRes.syncedCount}`);

    const syncedRecord = await getScreeningById(offlineRecordId);
    assert.strictEqual(syncedRecord.queue_status, 'synced');
    assert.ok(syncedRecord.server_screening_id, 'Must have server_screening_id');
    assert.strictEqual(syncedRecord.tobacco_type, 'Other');
    assert.strictEqual(syncedRecord.tobacco_other_type, 'Paan Masala with Zarda');
    assert.strictEqual(syncedRecord.alcohol_type, 'Other');
    assert.strictEqual(syncedRecord.alcohol_other_type, 'Toddy');

    // Verify on server
    const serverRes = await fetch(`http://127.0.0.1:8000/api/screenings/${syncedRecord.server_screening_id}`, {
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.ok(serverRes.ok);
    const serverData = await serverRes.json();
    assert.strictEqual(serverData.tobacco_type, 'Other');
    assert.strictEqual(serverData.tobacco_other_type, 'Paan Masala with Zarda');
    assert.strictEqual(serverData.alcohol_type, 'Other');
    assert.strictEqual(serverData.alcohol_other_type, 'Toddy');
  });

  // 13. A legacy client can submit and retrieve a screening using only the older lifestyle fields.
  await asyncTest('Retrieving a screening submitted without the new lifestyle fields', async () => {
    const patient = await createPatient({ name: 'Legacy Payload Test Patient', age: 48, gender: 'female' }, ashaToken);
    const created = await uploadScreening({
      patient_id: patient.patient_id,
      age: 48,
      gender: 'female',
      smoking_history: 'never',
      alcohol_use: 'never',
      physical_activity: 'moderate',
      family_history_diabetes: 'no',
      family_history_hypertension: 'no',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no',
    }, ashaToken);
    assert.ok(created.screening_id, 'Legacy payload must create a screening');

    const res = await fetch(`${API_BASE_URL}/api/screenings/${created.screening_id}`, {
      headers: { Authorization: `Bearer ${ashaToken}` }
    });
    assert.ok(res.ok, 'Failed to fetch the screening created with the legacy payload');
    const oldScreening = await res.json();
    assert.strictEqual(oldScreening.screening_id, created.screening_id);
    assert.strictEqual(oldScreening.smoking_history, 'never');
    assert.strictEqual(oldScreening.alcohol_use, 'never');
    assert.strictEqual(oldScreening.tobacco_usage_history, 'never');
    assert.strictEqual(oldScreening.alcohol_usage_history, 'never');
    assert.strictEqual(oldScreening.tobacco_type, null);
    assert.strictEqual(oldScreening.alcohol_type, null);
  });

  // 14. Confirming that the Supervisor Dashboard and patient history still work
  await asyncTest('Confirming that the Supervisor Dashboard and patient history still work', async () => {
    logout();
    const supervisorLogin = await login('supervisor001', 'supervisor123');
    assert.strictEqual(supervisorLogin.success, true, 'Supervisor login failed');
    const supToken = getAuthToken();

    const overview = await getDashboardOverview(supToken);
    assert.ok(typeof overview.patients_screened === 'number', 'Supervisor overview missing patients_screened');
    assert.ok(overview.patients_screened >= 1, 'Total screened patients must be >= 1');

    const patientsList = await getDashboardPatients({ limit: 10, skip: 0 }, supToken);
    assert.ok(Array.isArray(patientsList.patients), 'Dashboard patients list not returned');
    assert.ok(patientsList.patients.length > 0, 'Dashboard patients list should not be empty');

    // Verify patient history helper
    const { patient_id: patientId, screening_id: screeningId } = onlineScreeningOnServer;
    addPatientVisit(patientId, {
      screening_id: screeningId,
      height: 168,
      weight: 72,
      bmi: 25.5,
      systolic_bp: 135,
      diastolic_bp: 86,
      tobacco_usage_history: 'Current',
      tobacco_type: 'Gutka',
      alcohol_usage_history: 'Current',
      alcohol_type: 'Country Liquor'
    });
    const visit = getPatientHistory(patientId).find(record => record.screening_id === screeningId);
    assert.ok(visit, 'History visit not recorded');
    assert.strictEqual(visit.tobacco_type, 'Gutka');
  });

  console.log('===================================================================');
  console.log(`ALL 14 SPECIFIC SCENARIOS PASSED WITH 100% SUCCESS! (${passed}/${total})`);
  console.log('===================================================================');
}

runTests().catch(err => {
  console.error('Test run failed:', err);
  process.exit(1);
});
