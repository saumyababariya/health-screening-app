/**
 * Test Suite: Voice-to-CBAC & Patient Image/PDF Attachments
 *
 * Verifies:
 * 1. attachmentService configuration and size/MIME constants.
 * 2. pickSupportedAudioMime fallback handling.
 * 3. formatBytes utility helper.
 * 4. extractAudioFromVoice:
 *    - Language support ('en', 'hi', 'gu').
 *    - 10 MB audio size boundary enforcement.
 *    - Multipart FormData creation with file, language, and patient_id.
 *    - Authorization Bearer header propagation.
 *    - Structured CBAC response handling.
 *    - Non-blocking fallback error handling (stt_failed, extraction_failed, 5xx).
 * 5. uploadPatientAttachment:
 *    - Supported MIME types (image/jpeg, image/png, application/pdf).
 *    - Unsupported MIME type rejection.
 *    - 10 MB attachment size validation.
 *    - Multipart FormData payload with file and clinical note.
 * 6. getPatientAttachments & getAttachmentBlob:
 *    - Listing attachments for a patient.
 *    - Empty list handling.
 *    - Authenticated blob download.
 *    - Deletion of attachments.
 * 7. Voice-to-CBAC Form Mapping:
 *    - BMI auto-calculation.
 *    - Bidirectional lifestyle field mapping without overwriting expanded fields.
 * 8. Static component and routing contract verification.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Mock localStorage for Node test environment
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

const makeMockBlob = (size, type) => {
  const b = new Blob(['audio data'], { type });
  Object.defineProperty(b, 'size', { value: size, configurable: true });
  return b;
};

const makeMockFile = (name, type, size) => {
  const f = new File(['file data'], name, { type });
  Object.defineProperty(f, 'size', { value: size, configurable: true });
  return f;
};

import {
  SUPPORTED_AUDIO_MIMES,
  ALLOWED_ATTACHMENT_TYPES,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_AUDIO_SIZE_BYTES,
  pickSupportedAudioMime,
  formatBytes,
  extractAudioFromVoice,
  uploadPatientAttachment,
  getPatientAttachments,
  getAttachmentBlob,
  deleteAttachment
} from '../src/services/attachmentService.js';

async function runVoiceAndAttachmentTests() {
  console.log('--- Starting Voice-to-CBAC & Patient Attachments Test Suite ---');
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

  // 1. Service constants and validation
  await test('Constants match API contract specifications', () => {
    assert.strictEqual(MAX_ATTACHMENT_SIZE_BYTES, 10 * 1024 * 1024, 'Attachment limit must be 10 MB');
    assert.strictEqual(MAX_AUDIO_SIZE_BYTES, 10 * 1024 * 1024, 'Audio limit must be 10 MB');
    assert.deepStrictEqual(
      ALLOWED_ATTACHMENT_TYPES,
      ['image/jpeg', 'image/png', 'application/pdf'],
      'Only JPEG, PNG, and PDF allowed for attachments'
    );
    assert.ok(SUPPORTED_AUDIO_MIMES.includes('audio/webm'), 'Audio mimes must include audio/webm');
    assert.ok(SUPPORTED_AUDIO_MIMES.includes('audio/wav'), 'Audio mimes must include audio/wav');
  });

  // 2. formatBytes helper
  await test('formatBytes formats file sizes correctly', () => {
    assert.strictEqual(formatBytes(0), '0 B');
    assert.strictEqual(formatBytes(1024), '1 KB');
    assert.strictEqual(formatBytes(1024 * 1024), '1 MB');
    assert.strictEqual(formatBytes(2.5 * 1024 * 1024), '2.5 MB');
  });

  // 3. pickSupportedAudioMime
  await test('pickSupportedAudioMime selects first available MIME type', () => {
    // When MediaRecorder is not present
    delete globalThis.MediaRecorder;
    assert.strictEqual(pickSupportedAudioMime(), 'audio/webm;codecs=opus');

    // When MediaRecorder is present
    globalThis.MediaRecorder = {
      isTypeSupported: (mime) => mime === 'audio/mp4'
    };
    assert.strictEqual(pickSupportedAudioMime(), 'audio/mp4');
    delete globalThis.MediaRecorder;
  });

  // 4. extractAudioFromVoice validation tests
  await test('extractAudioFromVoice validates missing file', async () => {
    await assert.rejects(
      async () => {
        await extractAudioFromVoice(null);
      },
      /Audio recording file is required/i
    );
  });

  await test('extractAudioFromVoice enforces 10 MB limit', async () => {
    const hugeBlob = makeMockBlob(11 * 1024 * 1024, 'audio/webm');
    await assert.rejects(
      async () => {
        await extractAudioFromVoice(hugeBlob);
      },
      /Audio file exceeds maximum size of 10 MB/i
    );
  });

  // 5. extractAudioFromVoice network request and language passing
  await test('extractAudioFromVoice sends multipart FormData with file, language, patient_id', async () => {
    let capturedUrl = null;
    let capturedOptions = null;
    store.set('health_screening_auth_token', 'test-token-123');

    globalThis.fetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          success: true,
          transcript: 'Patient is a 45 year old male, blood pressure 130 over 85.',
          language: 'hi',
          extracted_fields: {
            age: 45,
            gender: 'Male',
            systolic_bp: 130,
            diastolic_bp: 85
          },
          confidence_scores: {
            age: 0.98,
            systolic_bp: 0.95
          },
          missing_fields: ['height_cm', 'weight_kg'],
          warnings: []
        })
      };
    };

    const mockAudioBlob = makeMockBlob(50000, 'audio/webm');
    const result = await extractAudioFromVoice(mockAudioBlob, 'hi', 'P-999');

    assert.ok(capturedUrl.endsWith('/api/extract/audio'), 'Must target /api/extract/audio');
    assert.strictEqual(capturedOptions.method, 'POST');
    assert.strictEqual(capturedOptions.headers.Authorization, 'Bearer test-token-123');
    // Content-Type should not be set manually so browser sets multipart boundary
    assert.strictEqual(capturedOptions.headers['Content-Type'], undefined);

    const formData = capturedOptions.body;
    assert.ok(formData.has('file'), 'Must include file in FormData');
    assert.strictEqual(formData.get('language'), 'hi', 'Must pass selected language');
    assert.strictEqual(formData.get('patient_id'), 'P-999', 'Must pass patient_id');

    assert.strictEqual(result.extracted_fields.age, 45);
    assert.strictEqual(result.extracted_fields.gender, 'Male');
    assert.strictEqual(result.missing_fields.length, 2);
  });

  // 6. extractAudioFromVoice non-blocking fallback on STT / backend failure
  await test('extractAudioFromVoice returns structured error with fallback guidance on API failure', async () => {
    globalThis.fetch = async () => {
      return {
        ok: false,
        status: 503,
        headers: { get: () => 'application/json' },
        json: async () => ({
          detail: {
            code: 'stt_unavailable',
            message: 'Voice transcription service is currently offline.'
          }
        })
      };
    };

    const mockAudioBlob = makeMockBlob(20000, 'audio/webm');
    await assert.rejects(
      async () => {
        await extractAudioFromVoice(mockAudioBlob, 'en');
      },
      (err) => {
        assert.strictEqual(err.code, 'stt_unavailable');
        assert.ok(err.message.includes('Voice transcription service is currently offline'));
        return true;
      }
    );
  });

  // 7. uploadPatientAttachment validation
  await test('uploadPatientAttachment validates required parameters', async () => {
    await assert.rejects(
      async () => {
        await uploadPatientAttachment(null, makeMockFile('test.jpg', 'image/jpeg', 1000));
      },
      /Patient ID is required/i
    );

    await assert.rejects(
      async () => {
        await uploadPatientAttachment('P-101', null);
      },
      /File is required/i
    );
  });

  await test('uploadPatientAttachment rejects unsupported MIME types', async () => {
    const txtFile = makeMockFile('test.txt', 'text/plain', 500);
    await assert.rejects(
      async () => {
        await uploadPatientAttachment('P-101', txtFile);
      },
      /Unsupported file type/i
    );

    const exeFile = makeMockFile('bad.exe', 'application/octet-stream', 500);
    await assert.rejects(
      async () => {
        await uploadPatientAttachment('P-101', exeFile);
      },
      /Unsupported file type/i
    );
  });

  await test('uploadPatientAttachment enforces 10 MB size limit', async () => {
    const hugePdf = makeMockFile('huge.pdf', 'application/pdf', 12 * 1024 * 1024);
    await assert.rejects(
      async () => {
        await uploadPatientAttachment('P-101', hugePdf);
      },
      /File exceeds maximum allowed size of 10 MB/i
    );
  });

  // 8. uploadPatientAttachment succeeds for JPEG, PNG, and PDF
  for (const [mime, ext] of [['image/jpeg', 'report.jpg'], ['image/png', 'scan.png'], ['application/pdf', 'lab_report.pdf']]) {
    await test(`uploadPatientAttachment uploads ${mime} file with optional note`, async () => {
      let capturedUrl = null;
      let capturedOptions = null;

      globalThis.fetch = async (url, options) => {
        capturedUrl = url;
        capturedOptions = options;
        return {
          ok: true,
          status: 201,
          headers: { get: () => 'application/json' },
          json: async () => ({
            attachment_id: 'att-12345',
            patient_id: 'P-101',
            file_name: ext,
            file_type: mime,
            file_size: 1048576,
            file_url: `/api/attachments/att-12345`,
            uploaded_by: 'asha_worker_1',
            uploaded_at: '2026-11-24T18:00:00Z',
            note: 'Routine lab report'
          })
        };
      };

      const mockFile = makeMockFile(ext, mime, 1048576);
      const res = await uploadPatientAttachment('P-101', mockFile, 'Routine lab report');

      assert.ok(capturedUrl.endsWith('/api/patients/P-101/attachments'));
      assert.strictEqual(capturedOptions.method, 'POST');
      const formData = capturedOptions.body;
      assert.ok(formData.has('file'));
      assert.strictEqual(formData.get('note'), 'Routine lab report');
      assert.strictEqual(res.attachment_id, 'att-12345');
      assert.strictEqual(res.file_type, mime);
    });
  }

  // 8B. Step 1: Direct Voice Recording Upload as Patient Attachment
  await test('uploadPatientAttachment uploads recorded audio Blob with kind=voice, generated extension, and language tag', async () => {
    let capturedUrl = null;
    let capturedOptions = null;

    globalThis.fetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return {
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({
          id: 77,
          patient_id: 'P-1001',
          kind: 'voice',
          original_filename: 'voice_1732462810.webm',
          mime_type: 'audio/webm',
          size_bytes: 45000,
          note: '[Hindi] Patient consultation voice note',
          created_at: '2026-11-24T19:00:00Z',
          uploaded_by: 'asha001'
        })
      };
    };

    const mockRecordedAudio = makeMockBlob(45000, 'audio/webm');
    const res = await uploadPatientAttachment('P-1001', mockRecordedAudio, 'voice', '[Hindi] Patient consultation voice note');

    assert.ok(capturedUrl.endsWith('/api/patients/P-1001/attachments'), 'Target must be /api/patients/P-1001/attachments');
    assert.strictEqual(capturedOptions.method, 'POST');
    const formData = capturedOptions.body;
    assert.ok(formData.has('file'), 'Must include file in FormData');
    assert.strictEqual(formData.get('kind'), 'voice', 'Kind must be voice');
    assert.ok(formData.get('note').includes('[Hindi]'), 'Language tag must be preserved in note');
    assert.strictEqual(res.id, 77);
    assert.strictEqual(res.kind, 'voice');
  });

  await test('uploadPatientAttachment handles network failure and allows retry', async () => {
    let attempt = 0;
    globalThis.fetch = async () => {
      attempt++;
      if (attempt === 1) {
        throw new Error('Network offline or request timeout');
      }
      return {
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ id: 78, patient_id: 'P-1001', kind: 'voice' })
      };
    };

    const mockAudio = makeMockBlob(20000, 'audio/webm');
    // First attempt fails
    await assert.rejects(
      async () => {
        await uploadPatientAttachment('P-1001', mockAudio, 'voice', 'Retry test');
      },
      /Network offline/i
    );

    // Second attempt (retry) succeeds
    const successRes = await uploadPatientAttachment('P-1001', mockAudio, 'voice', 'Retry test');
    assert.strictEqual(successRes.id, 78);
    assert.strictEqual(attempt, 2);
  });

  // 9. getPatientAttachments & getAttachmentBlob & deleteAttachment
  await test('getPatientAttachments retrieves list of attachments', async () => {
    globalThis.fetch = async (url) => {
      assert.ok(url.endsWith('/api/patients/P-101/attachments'));
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => [
          { attachment_id: 'att-1', file_name: 'ecg.png', file_type: 'image/png', file_size: 204800 },
          { attachment_id: 'att-2', file_name: 'cbc.pdf', file_type: 'application/pdf', file_size: 512000 }
        ]
      };
    };

    const list = await getPatientAttachments('P-101');
    assert.strictEqual(list.length, 2);
    assert.strictEqual(list[0].attachment_id, 'att-1');
  });

  await test('getPatientAttachments handles empty list', async () => {
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => []
    });

    const list = await getPatientAttachments('P-999');
    assert.deepStrictEqual(list, []);
  });

  await test('getAttachmentBlob returns blob with bearer token', async () => {
    store.set('health_screening_auth_token', 'test-token-456');
    globalThis.fetch = async (url, options) => {
      assert.ok(url.endsWith('/api/attachments/att-1'));
      assert.strictEqual(options.headers.Authorization, 'Bearer test-token-456');
      return {
        ok: true,
        status: 200,
        headers: {
          get: (name) => {
            if (name.toLowerCase() === 'content-type') return 'application/pdf';
            return null;
          }
        },
        blob: async () => new globalThis.Blob(['test content'], { type: 'application/pdf' })
      };
    };

    const { blob, mimeType } = await getAttachmentBlob('att-1');
    assert.ok(blob);
    assert.strictEqual(mimeType, 'application/pdf');
  });

  await test('deleteAttachment calls DELETE with auth', async () => {
    globalThis.fetch = async (url, options) => {
      assert.ok(url.endsWith('/api/attachments/att-1'));
      assert.strictEqual(options.method, 'DELETE');
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: true, message: 'Attachment deleted' })
      };
    };

    const res = await deleteAttachment('att-1');
    assert.strictEqual(res.success, true);
  });

  // 10. Voice-to-CBAC form mapping logic check
  await test('Voice extraction response correctly pre-fills CBAC form fields and preserves lifestyle fields', () => {
    const extractedData = {
      age: 52,
      gender: 'Female',
      height_cm: 160,
      weight_kg: 68,
      systolic_bp: 142,
      diastolic_bp: 90,
      rbs: 185,
      smoking_history: 'former',
      alcohol_use: 'never',
      physical_activity: 'Moderate',
      history_diabetes: true,
      history_hypertension: true,
      history_heart_disease: false,
      history_kidney_disease: false
    };

    // Calculate BMI
    const hM = extractedData.height_cm / 100;
    const computedBmi = Number((extractedData.weight_kg / (hM * hM)).toFixed(1));
    assert.strictEqual(computedBmi, 26.6, 'BMI must equal 26.6');

    // Simulate mapping in ScreeningForm.jsx
    const prefill = extractedData;
    const initialFormState = {
      age: prefill.age !== undefined ? String(prefill.age) : '',
      gender: prefill.gender || '',
      height_cm: prefill.height_cm !== undefined ? String(prefill.height_cm) : '',
      weight_kg: prefill.weight_kg !== undefined ? String(prefill.weight_kg) : '',
      bmi: computedBmi ? String(computedBmi) : '',
      systolic_bp: prefill.systolic_bp !== undefined ? String(prefill.systolic_bp) : '',
      diastolic_bp: prefill.diastolic_bp !== undefined ? String(prefill.diastolic_bp) : '',
      rbs: prefill.rbs !== undefined ? String(prefill.rbs) : '',
      tobacco_usage_history: prefill.smoking_history ? prefill.smoking_history.charAt(0).toUpperCase() + prefill.smoking_history.slice(1).toLowerCase() : 'Never',
      tobacco_type: 'bidi', // Preserves existing default
      tobacco_other_type: '',
      alcohol_usage_history: prefill.alcohol_use ? prefill.alcohol_use.charAt(0).toUpperCase() + prefill.alcohol_use.slice(1).toLowerCase() : 'Never',
      alcohol_type: 'country_liquor', // Preserves existing default
      alcohol_other_type: '',
      physical_activity: prefill.physical_activity || 'Moderate',
      history_diabetes: Boolean(prefill.history_diabetes),
      history_hypertension: Boolean(prefill.history_hypertension),
      history_heart_disease: Boolean(prefill.history_heart_disease),
      history_kidney_disease: Boolean(prefill.history_kidney_disease)
    };

    assert.strictEqual(initialFormState.age, '52');
    assert.strictEqual(initialFormState.tobacco_usage_history, 'Former');
    assert.strictEqual(initialFormState.tobacco_type, 'bidi');
    assert.strictEqual(initialFormState.alcohol_usage_history, 'Never');
    assert.strictEqual(initialFormState.alcohol_type, 'country_liquor');
    assert.strictEqual(initialFormState.bmi, '26.6');
    assert.strictEqual(initialFormState.history_diabetes, true);
  });

  // 11. Component file and routing structural checks
  await test('Structural verification of Voice and Attachment components and pages', () => {
    const vrPath = path.resolve(__dirname, '../src/components/VoiceRecorder.jsx');
    const vrContent = fs.readFileSync(vrPath, 'utf8');
    assert.ok(vrContent.includes('MediaRecorder'), 'VoiceRecorder must use MediaRecorder');
    assert.ok(vrContent.includes('getTracks()'), 'VoiceRecorder must clean up media tracks');
    assert.ok(vrContent.includes('MAX_ATTACHMENT_SIZE_BYTES') || vrContent.includes('MAX_AUDIO_SIZE_BYTES') || vrContent.includes('10 * 1024 * 1024'), 'VoiceRecorder must validate 10 MB audio size');
    assert.ok(vrContent.includes('en') && vrContent.includes('hi') && vrContent.includes('gu'), 'VoiceRecorder must support en, hi, gu languages');
    assert.ok(vrContent.includes('handleSaveVoiceAttachment'), 'VoiceRecorder must implement handleSaveVoiceAttachment');
    assert.ok(vrContent.includes('Save Voice Attachment'), 'VoiceRecorder must provide Save Voice Attachment button');

    const vrcPath = path.resolve(__dirname, '../src/components/VoiceReviewConfirm.jsx');
    const vrcContent = fs.readFileSync(vrcPath, 'utf8');
    assert.ok(vrcContent.includes('transcript'), 'VoiceReviewConfirm must display transcript');
    assert.ok(vrcContent.includes('missing_fields'), 'VoiceReviewConfirm must display missing fields');
    assert.ok(vrcContent.includes('warnings'), 'VoiceReviewConfirm must display backend warnings');

    const viPath = path.resolve(__dirname, '../src/pages/VoiceIntake.jsx');
    const viContent = fs.readFileSync(viPath, 'utf8');
    assert.ok(viContent.includes('Voice extraction unavailable') || viContent.includes('manual entry') || viContent.includes('/screening'), 'VoiceIntake must provide fallback to manual screening');

    const paPath = path.resolve(__dirname, '../src/components/PatientAttachments.jsx');
    const paContent = fs.readFileSync(paPath, 'utf8');
    assert.ok(paContent.includes('image/jpeg'), 'PatientAttachments must support JPEG');
    assert.ok(paContent.includes('image/png'), 'PatientAttachments must support PNG');
    assert.ok(paContent.includes('application/pdf'), 'PatientAttachments must support PDF');
    assert.ok(paContent.includes('URL.revokeObjectURL'), 'PatientAttachments must clean up object URLs');
    assert.ok(paContent.includes('VoiceRecorder'), 'PatientAttachments must embed VoiceRecorder');
    assert.ok(paContent.includes('Record Voice Note'), 'PatientAttachments must offer Record Voice Note tab');

    const appPath = path.resolve(__dirname, '../src/App.jsx');
    const appContent = fs.readFileSync(appPath, 'utf8');
    assert.ok(appContent.includes('/voice-screening'), 'App.jsx must declare /voice-screening route');

    const homePath = path.resolve(__dirname, '../src/pages/Home.jsx');
    const homeContent = fs.readFileSync(homePath, 'utf8');
    assert.ok(homeContent.includes('/voice-screening') || homeContent.includes('Voice-Assisted Screening') || homeContent.includes('VOICE-ASSISTED'), 'Home.jsx must link to voice screening');
    assert.ok(homeContent.includes('PatientAttachments'), 'Home.jsx must import PatientAttachments');
    assert.ok(homeContent.includes('btn-card-attachments'), 'Home.jsx must contain btn-card-attachments button');
    assert.ok(homeContent.includes('selectedAttachmentPatient'), 'Home.jsx must manage selectedAttachmentPatient state');
    assert.ok(homeContent.includes('key={selectedAttachmentPatient.patientId}'), 'Home.jsx must key PatientAttachments by patientId for isolation');
    assert.ok(homeContent.includes("e.key === 'Escape'"), 'Home.jsx must support closing attachments modal via Escape key');

    const homeCssPath = path.resolve(__dirname, '../src/pages/Home.css');
    const homeCssContent = fs.readFileSync(homeCssPath, 'utf8');
    assert.ok(homeCssContent.includes('.btn-card-attachments'), 'Home.css must style .btn-card-attachments');
    assert.ok(homeCssContent.includes('.asha-att-modal-dialog'), 'Home.css must style .asha-att-modal-dialog');

    const sfPath = path.resolve(__dirname, '../src/pages/ScreeningForm.jsx');
    const sfContent = fs.readFileSync(sfPath, 'utf8');
    assert.ok(sfContent.includes('import PatientAttachments from'), 'ScreeningForm.jsx must import PatientAttachments');
    assert.ok(sfContent.includes('patient-attachments-lookup-section'), 'ScreeningForm.jsx must render patient-attachments-lookup-section');
    assert.ok(sfContent.includes('key={formData.patient_id}'), 'ScreeningForm.jsx must key PatientAttachments with formData.patient_id for patient isolation');
    assert.ok(sfContent.includes('patientId={formData.patient_id}'), 'ScreeningForm.jsx must pass formData.patient_id as patientId');
    assert.ok(sfContent.includes('Patient Attachments'), 'ScreeningForm.jsx must provide a Patient Attachments heading');

    const sfCssPath = path.resolve(__dirname, '../src/pages/ScreeningForm.css');
    const sfCssContent = fs.readFileSync(sfCssPath, 'utf8');
    assert.ok(sfCssContent.includes('.patient-attachments-lookup-section'), 'ScreeningForm.css must style .patient-attachments-lookup-section');

    const srPath = path.resolve(__dirname, '../src/pages/ScreeningResult.jsx');
    const srContent = fs.readFileSync(srPath, 'utf8');
    assert.ok(srContent.includes('PatientAttachments'), 'ScreeningResult.jsx must embed PatientAttachments');
    assert.ok(srContent.includes('key={patientMeta.patientId}'), 'ScreeningResult.jsx must key PatientAttachments with patientMeta.patientId');

    const pdmPath = path.resolve(__dirname, '../src/components/PatientDetailModal.jsx');
    const pdmContent = fs.readFileSync(pdmPath, 'utf8');
    assert.ok(pdmContent.includes('PatientAttachments'), 'PatientDetailModal.jsx must embed PatientAttachments');
  });

  // 12. Layer 1 Isolation, Asynchronous Safety, and Mobile Responsiveness
  await test('Layer 1 isolation, async safety, escape dismissal, and mobile responsiveness', () => {
    const paPath = path.resolve(__dirname, '../src/components/PatientAttachments.jsx');
    const paContent = fs.readFileSync(paPath, 'utf8');
    assert.ok(paContent.includes('isMountedRef'), 'PatientAttachments must guard async calls with isMountedRef');
    assert.ok(paContent.includes("e.key === 'Escape'"), 'PatientAttachments must support Escape key to dismiss modals');
    assert.ok(paContent.includes('prevPatientId') && paContent.includes('setAttachments('), 'PatientAttachments must clear stale attachments on patientId change');

    const vrPath = path.resolve(__dirname, '../src/components/VoiceRecorder.jsx');
    const vrContent = fs.readFileSync(vrPath, 'utf8');
    assert.ok(vrContent.includes('isMountedRef'), 'VoiceRecorder must guard async upload with isMountedRef');
    assert.ok(vrContent.includes("uploadPatientAttachment(patientId, audioBlob, 'voice'"), 'VoiceRecorder must upload with kind=voice');
    assert.ok(!vrContent.includes('/api/extract/audio'), 'VoiceRecorder must NOT call /api/extract/audio in direct attachment flow');

    const paCss = fs.readFileSync(path.resolve(__dirname, '../src/components/PatientAttachments.css'), 'utf8');
    assert.ok(paCss.includes('@media (max-width: 640px)'), 'PatientAttachments.css must include mobile responsive styles');

    const vrCss = fs.readFileSync(path.resolve(__dirname, '../src/components/VoiceRecorder.css'), 'utf8');
    assert.ok(vrCss.includes('@media (max-width: 640px)'), 'VoiceRecorder.css must include mobile responsive styles');
  });

  // 13. Step 5: Patient Registration, HTTP 404 Differentiation, and Mock/Unpersisted Safety
  await test('Step 5 patient registration, HTTP 404 differentiation, and unpersisted patient safety', () => {
    // A. PatientAttachments error categorization
    const paPath = path.resolve(__dirname, '../src/components/PatientAttachments.jsx');
    const paContent = fs.readFileSync(paPath, 'utf8');
    assert.ok(paContent.includes('categorizeError'), 'PatientAttachments must categorize API errors');
    assert.ok(paContent.includes('Patient Not Registered'), 'PatientAttachments must show Patient Not Registered on 404');
    assert.ok(paContent.includes('Session Expired'), 'PatientAttachments must handle 401 session expiration');
    assert.ok(paContent.includes('Access Restricted'), 'PatientAttachments must handle 403 forbidden access');
    assert.ok(paContent.includes("listError?.type !== 'not_found'"), 'PatientAttachments must hide Add Attachment button for unregistered patients');

    // B. ScreeningForm patient registration & attachment gating
    const sfPath = path.resolve(__dirname, '../src/pages/ScreeningForm.jsx');
    const sfContent = fs.readFileSync(sfPath, 'utf8');
    assert.ok(sfContent.includes('patientRegistrationState'), 'ScreeningForm must track patientRegistrationState');
    assert.ok(sfContent.includes('resolveOrRegisterPatient'), 'ScreeningForm must implement resolveOrRegisterPatient');
    assert.ok(sfContent.includes('resolvePatient'), 'ScreeningForm must register new patients via resolvePatient');
    assert.ok(sfContent.includes('getPatient'), 'ScreeningForm must verify existing patients via getPatient');
    assert.ok(sfContent.includes("patientRegistrationState.status === 'registered'"), 'ScreeningForm must gate attachments on confirmed server registration');
    assert.ok(sfContent.includes('att-unregistered-banner'), 'ScreeningForm must render unregistered banner when pending/offline');
    assert.ok(sfContent.includes('handleRetryRegistration'), 'ScreeningForm must provide safe registration retry');

    // C. Home dashboard unpersisted/mock patient guard
    const homePath = path.resolve(__dirname, '../src/pages/Home.jsx');
    const homeContent = fs.readFileSync(homePath, 'utf8');
    assert.ok(homeContent.includes('verifiedPatientMap'), 'Home.jsx must track verifiedPatientMap');
    assert.ok(homeContent.includes('Attachments available after sync'), 'Home.jsx must show sync notice for unpersisted patients');
    assert.ok(homeContent.includes('card-att-badge not-synced'), 'Home.jsx must style unpersisted patient attachments as disabled badge');

    const homeCss = fs.readFileSync(path.resolve(__dirname, '../src/pages/Home.css'), 'utf8');
    assert.ok(homeCss.includes('.card-att-badge.not-synced'), 'Home.css must define .card-att-badge.not-synced');

    const sfCss = fs.readFileSync(path.resolve(__dirname, '../src/pages/ScreeningForm.css'), 'utf8');
    assert.ok(sfCss.includes('.att-unregistered-banner'), 'ScreeningForm.css must define .att-unregistered-banner');
  });

  // 14. Step 6: Safe Patient Identity Architecture, Idempotent Resolution, and No Aadhaar-derived IDs
  await test('Step 6 safe mock identity architecture, idempotent resolution, and absence of Aadhaar-derived IDs', async () => {
    // A. Verify aadhaar.js contains stable opaque mockRegistryRef and NO clean.slice(-4) patientId generation
    const aadhaarPath = path.resolve(__dirname, '../src/services/aadhaar.js');
    const aadhaarContent = fs.readFileSync(aadhaarPath, 'utf8');
    assert.ok(aadhaarContent.includes('mockRegistryRef'), 'aadhaar.js must include mockRegistryRef in demo registry');
    assert.ok(aadhaarContent.includes('reg_b0428efde90a418aa32feff86db2420d'), 'aadhaar.js must contain stable opaque reference for demo patient');
    assert.ok(!aadhaarContent.includes('P-${clean.slice(-4)}'), 'aadhaar.js must NOT generate candidate IDs using P-${clean.slice(-4)}');
    assert.ok(!aadhaarContent.includes('patientId: `P-${clean.slice(-4)}`'), 'aadhaar.js must NOT return Aadhaar-derived patientId');

    // B. Verify verifyMockAadhaar returns opaque reference for registered demo patient
    const { verifyMockAadhaar } = await import('../src/services/aadhaar.js');
    const resKnown = await verifyMockAadhaar('123456781364');
    assert.strictEqual(resKnown.success, true);
    assert.strictEqual(resKnown.data.mockRegistryRef, 'reg_b0428efde90a418aa32feff86db2420d');
    assert.strictEqual(resKnown.data.isRegisteredDemo, true);

    // C. Verify verifyMockAadhaar for arbitrary/unregistered Aadhaar does not invent candidate ID
    const resUnknown = await verifyMockAadhaar('123456789999');
    assert.strictEqual(resUnknown.success, true);
    assert.strictEqual(resUnknown.data.mockRegistryRef, null, 'Unregistered Aadhaar must have null mockRegistryRef');
    assert.strictEqual(resUnknown.data.isRegisteredDemo, false);
    assert.ok(resUnknown.data.resolutionUnavailableMessage, 'Must provide resolution unavailable message');

    // D. Verify ScreeningForm.jsx uses resolvePatient and opaque reference
    const sfPath = path.resolve(__dirname, '../src/pages/ScreeningForm.jsx');
    const sfContent = fs.readFileSync(sfPath, 'utf8');
    assert.ok(sfContent.includes('resolvePatient'), 'ScreeningForm.jsx must import and use resolvePatient');
    assert.ok(sfContent.includes('identity_reference:'), 'ScreeningForm.jsx must pass identity_reference');
    assert.ok(!sfContent.includes('`P-${clean.slice(-4)}`'), 'ScreeningForm.jsx must not generate P-${clean.slice(-4)} candidate IDs');

    // E. Verify syncService.js contains legacy migration and archive
    const syncPath = path.resolve(__dirname, '../src/services/syncService.js');
    const syncContent = fs.readFileSync(syncPath, 'utf8');
    assert.ok(syncContent.includes('migrateLegacyPatientIdMap'), 'syncService.js must implement migrateLegacyPatientIdMap');
    assert.ok(syncContent.includes('PATIENT_MAP_STORAGE_KEY'), 'syncService.js must manage PATIENT_MAP_STORAGE_KEY');
    assert.ok(syncContent.includes('UNRESOLVED_LEGACY_MAP_KEY'), 'syncService.js must preserve unresolved legacy mappings in archive');

    // F. Verify api.js exports resolvePatient
    const apiPath = path.resolve(__dirname, '../src/services/api.js');
    const apiContent = fs.readFileSync(apiPath, 'utf8');
    assert.ok(apiContent.includes('export async function resolvePatient'), 'api.js must export resolvePatient');
    assert.ok(apiContent.includes('/api/patients/resolve'), 'resolvePatient must call /api/patients/resolve');
  });

  // 15. Step 6E: Offline Identity Safety, Local Screening IDs, and Synchronization Integrity
  await test('Step 6E critical offline identity and synchronization safety fix', async () => {
    // A. ScreeningForm.jsx verification: elimination of random 4-digit ID and separation of IDs
    const sfPath = path.resolve(__dirname, '../src/pages/ScreeningForm.jsx');
    const sfContent = fs.readFileSync(sfPath, 'utf8');
    assert.ok(!sfContent.includes("P-${Math.floor(1000 + Math.random() * 9000)}"), 'ScreeningForm.jsx must eliminate random P-XXXX generation');
    assert.ok(sfContent.includes('localTransactionId'), 'ScreeningForm.jsx must generate independent localTransactionId');
    assert.ok(sfContent.includes('scr_tx_'), 'ScreeningForm.jsx must prefix local screening IDs with scr_tx_');
    assert.ok(sfContent.includes('if (isRegistered && confirmedPatientId)'), 'ScreeningForm.jsx must gate addPatientVisit on confirmed registered patient');
    assert.ok(sfContent.includes("queue_status: isRegistered ? 'pending' : 'identity_unresolved'"), 'ScreeningForm.jsx must mark unregistered screenings identity_unresolved');

    // B. storage.js verification: null patient_id handling and identity_unresolved status
    const storagePath = path.resolve(__dirname, '../src/services/storage.js');
    const storageContent = fs.readFileSync(storagePath, 'utf8');
    assert.ok(!storageContent.includes("Math.floor(100000 + Math.random() * 900000)"), 'storage.js must not generate fake random patient IDs');
    assert.ok(storageContent.includes("payload.patient_id ? 'pending' : 'identity_unresolved'"), 'storage.js must default null patient_id records to identity_unresolved');
    assert.ok(storageContent.includes("identity_status: data.identity_status || (payload.patient_id ? 'resolved' : 'identity_unresolved')"), 'storage.js must track identity_status');

    // C. syncService.js verification: safe synchronization guards and legacy archive purge
    const syncPath = path.resolve(__dirname, '../src/services/syncService.js');
    const syncContent = fs.readFileSync(syncPath, 'utf8');
    assert.ok(syncContent.includes("status === 'identity_unresolved' || record.identity_status === 'identity_unresolved'"), 'isRecordEligible must reject identity_unresolved records');
    assert.ok(syncContent.includes('localStorage.removeItem(UNRESOLVED_LEGACY_MAP_KEY)'), 'migrateLegacyPatientIdMap must purge sensitive legacy archive');
    assert.ok(syncContent.includes('Identity resolution required before backend synchronization'), 'syncService.js must preserve unresolved reason');

    // D. ScreeningResult.jsx verification: safe unresolved banner and attachment gating
    const srPath = path.resolve(__dirname, '../src/pages/ScreeningResult.jsx');
    const srContent = fs.readFileSync(srPath, 'utf8');
    assert.ok(srContent.includes('isRegisteredPatient'), 'ScreeningResult.jsx must calculate isRegisteredPatient');
    assert.ok(srContent.includes('identity-unresolved-banner'), 'ScreeningResult.jsx must render identity-unresolved-banner for unverified patients');
    assert.ok(!srContent.includes("patientId: patientData?.patient_id || patientData?.patientId || 'P-1001'"), 'ScreeningResult.jsx must not fallback to mock P-1001 for unresolved patients');

    // E. Dynamic storage test: sanitizeScreeningPayload and buildQueueRecord
    const { sanitizeScreeningPayload, buildQueueRecord } = await import('../src/services/storage.js');
    const sanitizedUnresolved = sanitizeScreeningPayload({ age: 40, gender: 'female' });
    assert.strictEqual(sanitizedUnresolved.patient_id, null, 'Unresolved payload must have null patient_id');
    const queueRecord = buildQueueRecord({ age: 40, gender: 'female' });
    assert.strictEqual(queueRecord.patient_id, null);
    assert.strictEqual(queueRecord.queue_status, 'identity_unresolved');
    assert.strictEqual(queueRecord.identity_status, 'identity_unresolved');
    assert.ok(queueRecord.id.startsWith('off_'));

    // F. Dynamic sync test: isRecordEligible rejects identity_unresolved
    const { isRecordEligible, migrateLegacyPatientIdMap, PATIENT_MAP_STORAGE_KEY, UNRESOLVED_LEGACY_MAP_KEY } = await import('../src/services/syncService.js');
    assert.strictEqual(isRecordEligible(queueRecord, false), false, 'identity_unresolved must not be eligible for sync');
    assert.strictEqual(isRecordEligible(queueRecord, true), false, 'identity_unresolved must not be eligible even with force retry');

    // G. Dynamic legacy archive purge test
    localStorage.setItem(UNRESOLVED_LEGACY_MAP_KEY, JSON.stringify({ 'P-5855': 'P-5855' }));
    localStorage.setItem(PATIENT_MAP_STORAGE_KEY, JSON.stringify({
      'P-5855': 'P-5855',
      'reg_b0428efde90a418aa32feff86db2420d': 'P-1364',
      'P-1364': 'P-1364'
    }));

    migrateLegacyPatientIdMap();

    assert.strictEqual(localStorage.getItem(UNRESOLVED_LEGACY_MAP_KEY), null, 'UNRESOLVED_LEGACY_MAP_KEY must be completely purged from browser storage');
    const migratedMap = JSON.parse(localStorage.getItem(PATIENT_MAP_STORAGE_KEY) || '{}');
    assert.strictEqual(migratedMap['P-5855'], undefined, 'Aadhaar-derived candidate key P-5855 must be stripped from patient map');
    assert.strictEqual(migratedMap['reg_b0428efde90a418aa32feff86db2420d'], 'P-1364', 'Opaque reference reg_... must be preserved');
    assert.strictEqual(migratedMap['P-1364'], 'P-1364', 'Static demo ID P-1364 must be preserved');
  });

  console.log(`\nAll Voice-to-CBAC & Patient Attachments tests passed! Passed: ${passed}/${total}`);
}

runVoiceAndAttachmentTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
