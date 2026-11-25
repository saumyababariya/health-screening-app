import assert from 'node:assert';
import { execSync } from 'node:child_process';
import { getPatients, getPatientHistory } from '../src/services/api.js';
import { login, getAuthToken } from '../src/services/auth.js';
import { uploadPatientAttachment, getPatientAttachments, deleteAttachment } from '../src/services/attachmentService.js';

// Setup browser globals for test environment
const storageMap = new Map();
globalThis.localStorage = {
  getItem: (k) => storageMap.get(k) || null,
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: (k) => storageMap.delete(k),
  clear: () => storageMap.clear()
};

async function runVerification() {
  console.log('\n======================================================');
  console.log('   VERIFYING FIXES FOR ISSUES 1, 2, AND 3');
  console.log('======================================================\n');

  // Step 1: Login as ASHA worker
  const loginRes = await login('asha001', 'asha123');
  assert.strictEqual(loginRes.success, true);
  const token = loginRes.user?.token || getAuthToken();
  assert.ok(token, 'JWT token must be present');
  console.log('✓ [PASS] ASHA Worker authenticated successfully');

  // Step 2: Test Issue 1 - Patient History API (GET /api/patients)
  const allPatientsRes = await getPatients({ page: 1, limit: 10 }, token);
  assert.ok(allPatientsRes.items, 'Items must be returned');
  assert.ok(allPatientsRes.total >= 6, `Total registered patients in test DB must be >= 6 (got ${allPatientsRes.total})`);
  assert.strictEqual(allPatientsRes.page, 1);
  console.log(`✓ [PASS] Issue 1: GET /api/patients returned ${allPatientsRes.items.length} items out of ${allPatientsRes.total} total registered patients`);

  // Search by substring
  const searchRes = await getPatients({ q: 'Audit' }, token);
  assert.ok(searchRes.items.length > 0, 'Search by "Audit" must return results');
  for (const item of searchRes.items) {
    const matched = item.name.toLowerCase().includes('audit') || item.patient_id.toLowerCase().includes('audit');
    assert.strictEqual(matched, true, `Item ${item.patient_id} (${item.name}) must match query "Audit"`);
  }
  console.log(`✓ [PASS] Issue 1: Search query q=Audit returned ${searchRes.items.length} matched records`);

  // Longitudinal history on a patient
  const targetPatient = allPatientsRes.items[0];
  const historyRes = await getPatientHistory(targetPatient.patient_id, token);
  assert.strictEqual(historyRes.patient_id, targetPatient.patient_id);
  assert.ok(Array.isArray(historyRes.screenings), 'Screenings must be an array');
  console.log(`✓ [PASS] Issue 1: GET /api/patients/{id}/history returned ${historyRes.screenings.length} screening visit(s) for ${targetPatient.patient_id}`);

  // Step 3: Test Issue 2 - Attachments listing, upload, and deletion across patients
  // Use an existing patient with 0 attachments so we preserve the 290 patient table count
  const testPatient = allPatientsRes.items.find(p => p.patient_id !== 'P-8d17cdec') || allPatientsRes.items[1];
  console.log(`✓ [PASS] Using existing patient for attachment verification: ${testPatient.patient_id}`);

  // Empty state check
  const initialAtts = await getPatientAttachments(testPatient.patient_id);
  assert.strictEqual(initialAtts.length, 0, 'New patient must have 0 attachments initially');
  console.log('✓ [PASS] Issue 2: Empty state verified for patient with 0 attachments');

  // Upload clinical image attachment
  const fakePng = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(0)])], { type: 'image/png' });
  const uploaded = await uploadPatientAttachment(testPatient.patient_id, fakePng, 'image', 'Clinical lesion check');
  assert.ok(uploaded && uploaded.id);
  assert.strictEqual(uploaded.patient_id, testPatient.patient_id);
  assert.strictEqual(uploaded.kind, 'image');
  assert.strictEqual(uploaded.note, 'Clinical lesion check');
  console.log(`✓ [PASS] Issue 2: Uploaded image attachment (id: ${uploaded.id}, note: "${uploaded.note}")`);

  // Verify list reflects upload
  const updatedAtts = await getPatientAttachments(testPatient.patient_id);
  assert.strictEqual(updatedAtts.length, 1);
  assert.strictEqual(updatedAtts[0].id, uploaded.id);
  assert.strictEqual(updatedAtts[0].note, 'Clinical lesion check');
  console.log('✓ [PASS] Issue 2: Attachments list correctly returned 1 attachment with metadata');

  // Delete attachment
  const deleteRes = await deleteAttachment(uploaded.id);
  assert.strictEqual(deleteRes.id, uploaded.id);
  const afterDeleteAtts = await getPatientAttachments(testPatient.patient_id);
  assert.strictEqual(afterDeleteAtts.length, 0);
  console.log('✓ [PASS] Issue 2: Attachment successfully deleted');

  // Step 4: Test Issue 3 - In PatientAttachments, no <form> or type="submit" elements exist
  const fs = await import('node:fs');
  const patientAttachmentsSource = fs.readFileSync('frontend/src/components/PatientAttachments.jsx', 'utf-8');
  assert.strictEqual(patientAttachmentsSource.includes('<form'), false, 'PatientAttachments.jsx must NOT contain any <form> tags');
  assert.strictEqual(patientAttachmentsSource.includes('type="submit"'), false, 'PatientAttachments.jsx must NOT contain type="submit"');
  console.log('✓ [PASS] Issue 3: PatientAttachments.jsx verified free of <form> and type="submit" tags');

  // Step 5: Verify Production Database Integrity
  const pyScript = "import sqlite3; con = sqlite3.connect('backend/health_screening.db'); cur = con.cursor(); p = cur.execute('SELECT COUNT(*) FROM patients').fetchone()[0]; s = cur.execute('SELECT COUNT(*) FROM screenings').fetchone()[0]; a = cur.execute('SELECT COUNT(*) FROM attachments').fetchone()[0]; print(f'{p},{s},{a}')";
  const output = execSync(`.\\backend\\.venv\\Scripts\\python.exe -c "${pyScript}"`, { encoding: 'utf-8' }).trim();
  const [pCount, sCount, aCount] = output.split(',').map(Number);
  assert.strictEqual(pCount, 290, `Production database patients must remain exactly 290 (got ${pCount})`);
  assert.strictEqual(sCount, 286, `Production database screenings must remain exactly 286 (got ${sCount})`);
  assert.strictEqual(aCount, 2, `Production database attachments must remain exactly 2 (got ${aCount})`);
  console.log(`✓ [PASS] Production Database Untouched: 290 patients, 286 screenings, 2 attachments preserved.`);

  console.log('\n======================================================');
  console.log('   ALL VERIFICATION CHECKS PASSED FOR ISSUES 1, 2 & 3!');
  console.log('======================================================\n');
}

runVerification().catch(err => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
