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
globalThis.window = { localStorage: globalThis.localStorage };

// Import Dexie database and storage module
import { db } from '../src/services/db.js';
import {
  enqueueScreening,
  getPendingScreenings,
  getScreeningById,
  updateScreeningStatus,
  updateScreening,
  countPendingScreenings,
  removeScreening,
  clearAllScreenings,
  migrateFromLocalStorage,
  sanitizeScreeningPayload,
  LEGACY_STORAGE_KEY
} from '../src/services/storage.js';

async function runTests() {
  console.log('--- Starting Storage Service Test Suite ---');
  let passed = 0;
  let total = 0;

  function test(name, fn) {
    total++;
    try {
      fn();
      passed++;
      console.log(`✓ [PASS] ${name}`);
    } catch (err) {
      console.error(`✗ [FAIL] ${name}:`, err);
      throw err;
    }
  }

  async function asyncTest(name, fn) {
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

  // 1. Aadhaar and sensitive data stripping
  test('Sanitization removes raw and masked Aadhaar and credentials', () => {
    const raw = {
      patient_id: 'P-1001',
      patientName: 'Kavita Devi',
      age: '45',
      gender: 'female',
      aadhaar: '123456789012',
      aadhaarNumber: '1234 5678 9012',
      rawAadhaar: '123456789012',
      maskedAadhaar: 'XXXX-XXXX-9012',
      password: 'secretPassword123',
      token: 'jwt.token.here',
      systolic_bp: '130',
      diastolic_bp: '85',
      blood_glucose: '120',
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
    };

    const sanitized = sanitizeScreeningPayload(raw);
    assert.strictEqual(sanitized.patient_id, 'P-1001');
    assert.strictEqual(sanitized.age, 45);
    assert.strictEqual(sanitized.systolic_bp, 130);
    assert.strictEqual(sanitized.diastolic_bp, 85);
    assert.strictEqual(sanitized.blood_glucose, 120);
    assert.strictEqual(sanitized.aadhaar, undefined);
    assert.strictEqual(sanitized.aadhaarNumber, undefined);
    assert.strictEqual(sanitized.rawAadhaar, undefined);
    assert.strictEqual(sanitized.maskedAadhaar, undefined);
    assert.strictEqual(sanitized.password, undefined);
    assert.strictEqual(sanitized.token, undefined);
  });

  // Clear DB before testing enqueue
  await clearAllScreenings();

  // 2. Test enqueueing and retrieval
  await asyncTest('Test enqueueing and retrieval', async () => {
    const sampleRecord = {
      patient_id: 'P-2001',
      patientName: 'Sunita Mehra',
      age: 42,
      gender: 'female',
      smoking_history: 'never',
      alcohol_use: 'never',
      physical_activity: 'moderate',
      systolic_bp: 128,
      diastolic_bp: 82,
      blood_glucose: 110,
      family_history_diabetes: 'no',
      family_history_hypertension: 'yes',
      family_history_heart_disease: 'no',
      prev_diabetes: 'no',
      prev_hypertension: 'no',
      prev_cvd: 'no',
      on_bp_medication: 'no',
      symptoms: ['headache', 'dizziness']
    };

    const enqueued = await enqueueScreening(sampleRecord);
    assert.ok(enqueued.id.startsWith('off_'), 'Generated ID starts with off_ prefix');
    assert.strictEqual(enqueued.patient_id, 'P-2001');
    assert.strictEqual(enqueued.queue_status, 'pending');
    assert.strictEqual(enqueued.retry_count, 0);
    assert.strictEqual(enqueued.last_error, null);
    assert.strictEqual(enqueued.payload.symptoms, 'headache, dizziness');

    const all = await getPendingScreenings();
    assert.strictEqual(all.length, 1);
    assert.strictEqual(all[0].id, enqueued.id);
    assert.strictEqual(all[0].patient_id, 'P-2001');

    const byId = await getScreeningById(enqueued.id);
    assert.ok(byId);
    assert.strictEqual(byId.id, enqueued.id);
  });

  // 3. Test updating and removing records
  await asyncTest('Test updating queue status, retry count, and removing records', async () => {
    const all = await getPendingScreenings();
    const id = all[0].id;

    // Update status to syncing
    const syncing = await updateScreeningStatus(id, 'syncing');
    assert.strictEqual(syncing.queue_status, 'syncing');

    // Update status to failed with error
    const failed = await updateScreeningStatus(id, 'failed', 'Connection timeout');
    assert.strictEqual(failed.queue_status, 'failed');
    assert.strictEqual(failed.retry_count, 1);
    assert.strictEqual(failed.last_error, 'Connection timeout');

    // Update custom properties
    const updated = await updateScreening(id, { notes: 'Re-tested blood pressure' });
    assert.strictEqual(updated.notes, 'Re-tested blood pressure');

    // Test count
    const countBefore = await countPendingScreenings();
    assert.strictEqual(countBefore, 1);

    // Remove record
    const removed = await removeScreening(id);
    assert.strictEqual(removed, true);

    const countAfter = await countPendingScreenings();
    assert.strictEqual(countAfter, 0);
  });

  // 4. Test duplicate prevention
  await asyncTest('Test duplicate prevention during enqueue and manual insertion', async () => {
    await clearAllScreenings();
    const item1 = await enqueueScreening({ patient_id: 'P-3001', age: 50, systolic_bp: 140, diastolic_bp: 90 });
    
    // Attempting to add an identical record with same id directly to Dexie table should fail with ConstraintError
    let threw = false;
    try {
      await db.pending_screenings.add({ ...item1 });
    } catch {
      threw = true;
    }
    assert.strictEqual(threw, true, 'Duplicate key insertion throws ConstraintError');

    const total = await countPendingScreenings();
    assert.strictEqual(total, 1, 'Only 1 record exists in queue');
  });

  // 5. Test migration from the existing localStorage queue
  await asyncTest('Test migration from existing localStorage queue with persistence check and duplicate prevention', async () => {
    await clearAllScreenings();
    
    // Seed localStorage with legacy records
    const legacyQueue = [
      {
        localId: 'off_legacy_001',
        patientId: 'P-4001',
        patientName: 'Aarti Sharma',
        age: 39,
        gender: 'female',
        sys_bp: 136,
        dia_bp: 86,
        glucose: 142,
        smoking: 'never',
        alcohol: 'never',
        activity: 'moderate',
        fam_diabetes: 'yes',
        fam_hypertension: 'no',
        fam_cvd: 'no',
        prev_diabetes: 'no',
        prev_hypertension: 'no',
        prev_cvd: 'no',
        on_bp_medication: 'no',
        submittedAt: '2026-10-18T10:00:00.000Z',
        syncStatus: 'pending',
        aadhaar: '999988887777' // sensitive field to be stripped during migration
      },
      {
        localId: 'off_legacy_002',
        patientId: 'P-4002',
        patientName: 'Ramesh Patel',
        age: 55,
        gender: 'male',
        sys_bp: 150,
        dia_bp: 95,
        glucose: 160,
        smoking: 'former',
        alcohol: 'rarely',
        activity: 'sedentary',
        fam_diabetes: 'yes',
        fam_hypertension: 'yes',
        fam_cvd: 'yes',
        prev_diabetes: 'no',
        prev_hypertension: 'yes',
        prev_cvd: 'no',
        on_bp_medication: 'yes',
        submittedAt: '2026-10-19T11:00:00.000Z',
        syncStatus: 'pending'
      }
    ];

    globalThis.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(legacyQueue));

    // Run migration
    const res = await migrateFromLocalStorage();
    assert.strictEqual(res.migrated, 2, '2 legacy records migrated');
    assert.strictEqual(res.skipped, 0, '0 skipped');

    // Confirm IndexedDB received records
    const p1 = await getScreeningById('off_legacy_001');
    assert.ok(p1, 'First legacy record found in IndexedDB');
    assert.strictEqual(p1.patient_id, 'P-4001');
    assert.strictEqual(p1.payload.systolic_bp, 136);
    assert.strictEqual(p1.aadhaar, undefined, 'Aadhaar was stripped');
    assert.strictEqual(p1.payload.aadhaar, undefined);

    const p2 = await getScreeningById('off_legacy_002');
    assert.ok(p2, 'Second legacy record found in IndexedDB');
    assert.strictEqual(p2.patient_id, 'P-4002');
    assert.strictEqual(p2.payload.systolic_bp, 150);

    // Confirm localStorage was cleaned up
    const remainingLocal = globalThis.localStorage.getItem(LEGACY_STORAGE_KEY);
    assert.strictEqual(remainingLocal, null, 'Legacy localStorage queue is emptied after confirmed persistence');

    // Test repeatability: running migration again does nothing harmful
    const secondRun = await migrateFromLocalStorage();
    assert.strictEqual(secondRun.migrated, 0);
    assert.strictEqual(secondRun.skipped, 0);

    // Test duplicate prevention during migration if localStorage has duplicate ID
    globalThis.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify([
      legacyQueue[0], // Already in IndexedDB
      {
        localId: 'off_legacy_003',
        patientId: 'P-4003',
        age: 28,
        gender: 'female',
        smoking: 'never',
        alcohol: 'never',
        activity: 'moderate',
        fam_diabetes: 'no',
        fam_hypertension: 'no',
        fam_cvd: 'no',
        prev_diabetes: 'no',
        prev_hypertension: 'no',
        prev_cvd: 'no',
        on_bp_medication: 'no'
      }
    ]));

    const thirdRun = await migrateFromLocalStorage();
    assert.strictEqual(thirdRun.skipped, 1, 'Duplicate item was safely skipped');
    assert.strictEqual(thirdRun.migrated, 1, 'New item was migrated');
    
    const count = await countPendingScreenings();
    assert.strictEqual(count, 3, 'Total records in IndexedDB is now 3');
  });

  // 6. Test records remain available after reinitializing the storage service
  await asyncTest('Test that records remain available after reinitializing database connection', async () => {
    // Current count is 3
    const countBeforeClose = await countPendingScreenings();
    assert.strictEqual(countBeforeClose, 3);

    // Close Dexie DB connection to simulate page refresh / restart
    db.close();

    // Reopen Dexie DB
    await db.open();

    const countAfterReopen = await db.pending_screenings.count();
    assert.strictEqual(countAfterReopen, 3, 'All records persisted across connection reinitialization');

    const records = await db.pending_screenings.toArray();
    assert.strictEqual(records.length, 3);
    const ids = records.map(r => r.id);
    assert.ok(ids.includes('off_legacy_001'));
    assert.ok(ids.includes('off_legacy_002'));
    assert.ok(ids.includes('off_legacy_003'));
  });

  console.log(`\nAll tests passed! Passed: ${passed}/${total}`);
}

runTests().catch(err => {
  console.error('Fatal error in tests:', err);
  process.exit(1);
});
