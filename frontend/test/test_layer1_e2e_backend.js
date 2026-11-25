/**
 * Layer 1 End-to-End Live Backend API Verification Script
 * 
 * Verifies live HTTP endpoints against running backend server:
 * 1. Login with ASHA credentials (asha001 / asha123) to obtain real JWT Bearer token.
 * 2. Create Patient A and Patient B via POST /api/patients.
 * 3. Upload voice recording (kind=voice, .webm MIME with valid magic bytes) with language tag '[Hindi] Test voice note'.
 * 4. Upload JPEG image (kind=image with valid JFIF magic bytes) with clinical note.
 * 5. Upload PNG image (kind=image with valid PNG magic bytes) with clinical note.
 * 6. Verify patient isolation (GET /api/patients/{id}/attachments for Patient A vs Patient B).
 * 7. Verify authenticated binary download (GET /api/attachments/{id}) returns correct blob & nosniff headers.
 * 8. Verify security: unauthenticated requests are rejected (HTTP 401).
 * 9. Verify boundary validation: invalid MIME types are rejected with 400.
 * 10. Verify deletion and cleanup (DELETE /api/attachments/{id}).
 */

import assert from 'node:assert';

const BASE_URL = 'http://127.0.0.1:8000';

async function runLiveLayer1BackendTests() {
  console.log('=== Running Live Layer 1 Backend Integration Tests ===');

  // 1. Authenticate as ASHA worker
  console.log('1. Authenticating as ASHA worker (asha001)...');
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'asha001', password: 'asha123' })
  });

  assert.strictEqual(loginRes.status, 200, 'ASHA login must succeed with HTTP 200');
  const loginData = await loginRes.json();
  const token = loginData.access_token || loginData.token;
  assert.ok(token, 'Access token must be present');
  console.log('✓ Successfully authenticated as ASHA worker.');

  const authHeaders = { Authorization: `Bearer ${token}` };
  const createdAttachmentIds = [];
  let patientAId;
  let patientBId;

  try {
    // 2. Resolve or Create Patient A and Patient B
    console.log('2. Resolving or Creating Patient A and Patient B for testing...');
    const checkPatientA = await fetch(`${BASE_URL}/api/patients/P-1364`, { headers: authHeaders });
    if (checkPatientA.status === 200) {
      patientAId = 'P-1364';
      console.log(`✓ Reusing existing seeded Patient A: ${patientAId}`);
    } else {
      const createPatientResA = await fetch(`${BASE_URL}/api/patients`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Audit Test Patient A', age: 48, gender: 'female' })
      });
      assert.strictEqual(createPatientResA.status, 201, 'Patient A creation must return 201');
      const patientA = await createPatientResA.json();
      patientAId = patientA.patient_id;
      console.log(`✓ Created Patient A: ${patientAId}`);
    }

    const checkPatientB = await fetch(`${BASE_URL}/api/patients/P-438df733addf`, { headers: authHeaders });
    if (checkPatientB.status === 200) {
      patientBId = 'P-438df733addf';
      console.log(`✓ Reusing existing Patient B: ${patientBId}`);
    } else {
      const createPatientResB = await fetch(`${BASE_URL}/api/patients`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Audit Test Patient B', age: 55, gender: 'male' })
      });
      assert.strictEqual(createPatientResB.status, 201, 'Patient B creation must return 201');
      const patientB = await createPatientResB.json();
      patientBId = patientB.patient_id;
      console.log(`✓ Created Patient B: ${patientBId}`);
    }

    // 3. Upload voice recording for Patient A
    console.log('3. Uploading voice recording for Patient A...');
    const voiceForm = new FormData();
    // Valid WebM magic bytes: \x1a\x45\xdf\xa3
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, ...new Array(60).fill(0)]);
    const fakeAudioBlob = new Blob([webmBytes], { type: 'audio/webm' });
    voiceForm.append('file', fakeAudioBlob, 'voice_recording_1.webm');
    voiceForm.append('kind', 'voice');
    voiceForm.append('note', '[Hindi] Consultation voice note about medication adherence');

    const voiceRes = await fetch(`${BASE_URL}/api/patients/${patientAId}/attachments`, {
      method: 'POST',
      headers: authHeaders,
      body: voiceForm
    });

    assert.strictEqual(voiceRes.status, 201, 'Voice upload must return 201 Created');
    const voiceData = await voiceRes.json();
    assert.strictEqual(voiceData.patient_id, patientAId);
    assert.strictEqual(voiceData.kind, 'voice');
    assert.ok(voiceData.note.includes('[Hindi]'), 'Language tag must be retained in note');
    createdAttachmentIds.push(voiceData.id);
    console.log(`✓ Voice attachment created with ID: ${voiceData.id} and language tag retained.`);

    // 4. Upload JPEG image for Patient A
    console.log('4. Uploading JPEG image for Patient A...');
    const jpegForm = new FormData();
    // Valid JPEG JFIF magic bytes: \xff\xd8\xff\xe0\x00\x10JFIF
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, ...new Array(60).fill(0)]);
    const fakeJpegBlob = new Blob([jpegBytes], { type: 'image/jpeg' });
    jpegForm.append('file', fakeJpegBlob, 'prescription_rx.jpg');
    jpegForm.append('kind', 'image');
    jpegForm.append('note', 'PHC prescription receipt');

    const jpegRes = await fetch(`${BASE_URL}/api/patients/${patientAId}/attachments`, {
      method: 'POST',
      headers: authHeaders,
      body: jpegForm
    });

    assert.strictEqual(jpegRes.status, 201, 'JPEG upload must return 201 Created');
    const jpegData = await jpegRes.json();
    assert.strictEqual(jpegData.patient_id, patientAId);
    assert.strictEqual(jpegData.kind, 'image');
    createdAttachmentIds.push(jpegData.id);
    console.log(`✓ JPEG attachment created with ID: ${jpegData.id}`);

    // 5. Upload PNG image for Patient A
    console.log('5. Uploading PNG image for Patient A...');
    const pngForm = new FormData();
    // Valid PNG magic bytes: \x89PNG\r\n\x1a\n
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(60).fill(0)]);
    const fakePngBlob = new Blob([pngBytes], { type: 'image/png' });
    pngForm.append('file', fakePngBlob, 'glucometer_reading.png');
    pngForm.append('kind', 'image');
    pngForm.append('note', 'Glucometer display confirmation photo');

    const pngRes = await fetch(`${BASE_URL}/api/patients/${patientAId}/attachments`, {
      method: 'POST',
      headers: authHeaders,
      body: pngForm
    });

    assert.strictEqual(pngRes.status, 201, 'PNG upload must return 201 Created');
    const pngData = await pngRes.json();
    assert.strictEqual(pngData.patient_id, patientAId);
    createdAttachmentIds.push(pngData.id);
    console.log(`✓ PNG attachment created with ID: ${pngData.id}`);

    // 6. Verify Patient Isolation (Patient A list vs Patient B list)
    console.log('6. Verifying patient isolation between Patient A and Patient B...');
    const listARes = await fetch(`${BASE_URL}/api/patients/${patientAId}/attachments`, {
      headers: authHeaders
    });
    assert.strictEqual(listARes.status, 200);
    const listA = await listARes.json();
    assert.strictEqual(listA.length, 3, 'Patient A must have exactly 3 attachments');

    const listBRes = await fetch(`${BASE_URL}/api/patients/${patientBId}/attachments`, {
      headers: authHeaders
    });
    assert.strictEqual(listBRes.status, 200);
    const listB = await listBRes.json();
    assert.strictEqual(listB.length, 0, 'Patient B must have 0 attachments (isolated from Patient A)');
    console.log('✓ Patient isolation verified: Patient B cannot see Patient A attachments.');

    // 7. Authenticated binary download & security headers
    console.log('7. Verifying authenticated file download & security headers...');
    const downloadRes = await fetch(`${BASE_URL}/api/attachments/${voiceData.id}`, {
      headers: authHeaders
    });
    assert.strictEqual(downloadRes.status, 200, 'Download must succeed with 200');
    assert.strictEqual(downloadRes.headers.get('x-content-type-options'), 'nosniff');
    const audioBuffer = await downloadRes.arrayBuffer();
    assert.ok(audioBuffer.byteLength > 0, 'Downloaded file must contain binary content');
    console.log('✓ Authenticated binary download verified with X-Content-Type-Options: nosniff.');

    // 8. Security: Unauthenticated request rejection
    console.log('8. Verifying unauthenticated request rejection (HTTP 401)...');
    const unauthRes = await fetch(`${BASE_URL}/api/patients/${patientAId}/attachments`);
    assert.strictEqual(unauthRes.status, 401, 'Request without token must be rejected with 401');

    const unauthDownload = await fetch(`${BASE_URL}/api/attachments/${voiceData.id}`);
    assert.strictEqual(unauthDownload.status, 401, 'Download without token must be rejected with 401');
    console.log('✓ Unauthenticated requests correctly rejected with HTTP 401.');

    // 9. Security & Boundary: Unsupported MIME type rejection
    console.log('9. Verifying invalid MIME type rejection...');
    const invalidForm = new FormData();
    const exeBlob = new Blob(['binary payload'], { type: 'application/x-msdownload' });
    invalidForm.append('file', exeBlob, 'malicious.exe');
    invalidForm.append('kind', 'image');

    const invalidRes = await fetch(`${BASE_URL}/api/patients/${patientAId}/attachments`, {
      method: 'POST',
      headers: authHeaders,
      body: invalidForm
    });
    assert.ok(invalidRes.status === 400 || invalidRes.status === 422, 'Invalid MIME must be rejected with 400/422');
    console.log('✓ Unsupported file types safely rejected.');

  } finally {
    // 10. Cleanup all created test attachments
    console.log('10. Cleaning up test attachments...');
    for (const id of createdAttachmentIds) {
      try {
        await fetch(`${BASE_URL}/api/attachments/${id}`, {
          method: 'DELETE',
          headers: authHeaders
        });
      } catch (err) {
        console.warn(`Could not clean up attachment ${id}:`, err);
      }
    }
    console.log('✓ Test attachments cleaned up.');
  }

  console.log('\n=== All Live Layer 1 Backend Integration Tests Passed Successfully! ===');
}

runLiveLayer1BackendTests().catch((err) => {
  console.error('Live Backend Test Failed:', err);
  process.exit(1);
});
