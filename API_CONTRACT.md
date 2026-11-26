# API Contract: Multimodal Groundwork & Patient Attachments

This document defines the interface and data contract for multimodal groundwork in the ASHA HealthScreen platform. It covers voice-to-CBAC field extraction, patient attachment storage (voice recordings, clinical images, and medical PDFs), error formats, constraints, and the canonical CBAC field definitions.

---

## 1. Overview & Architectural Principles

1. **Role of Multimodal Components**:
   - **Voice (Audio)**: Used for automated speech recognition (ASR) and mapping to structured CBAC screening form fields. If audio extraction fails or encounters ambiguous input, the frontend gracefully falls back to manual entry without blocking the ASHA worker.
   - **Images & Documents (PDFs)**: Stored strictly as attachments for doctor and supervisor review (e.g., photos of physical prescriptions, prior clinical test reports, ECG strips, ulcer/lesion photos). They do not directly feed the ML inference pipeline.
2. **Security & Storage Isolation**:
   - Client-uploaded filenames are **never** used for physical file paths. Files are stored on the server using random UUID-based filenames in an isolated `uploads/` directory managed via an abstracted storage helper (`save_file`, `open_file`, `delete_file`).
   - Server-assigned storage filenames (`stored_filename`) are strictly internal and are **never exposed** in any API response.
   - File downloads are served with `X-Content-Type-Options: nosniff` and a sanitized `Content-Disposition` filename.
   - All attachment endpoints require standard Bearer JWT authentication matching the existing patient APIs.
3. **Authorization Rules**:
   - **Read / Download / List**: Any active authenticated user can list and download attachments for any existing patient. The app currently has no patient-to-ASHA assignment check.
   - **Delete**: Restricted to the original uploader (`uploaded_by == current_user.user_id`) or a user with a `SUPERVISOR` or `ADMIN` role. Other users attempting deletion receive `403 Forbidden`.
4. **MIME Allowlist & Size Limits**:
   - **Maximum File Size**: **10 MB** (`10,485,760 bytes`). Files exceeding this limit are rejected immediately (`400 Bad Request`).
   - **MIME Parameter Stripping**: MIME parameters (such as `audio/webm;codecs=opus`) are stripped to base MIME type (`audio/webm`) prior to validation.
   - **Content Magic Bytes Validation**: Uploaded file contents are validated against magic byte signatures matching the claimed format (JPEG, PNG, PDF, WebM, OGG, WAV, MP3, MP4/M4A). Mismatches are rejected with error code `unsupported_mime_type`.
   - **Allowed MIME Types**:
     - Voice: `audio/webm`, `audio/mp4`, `audio/mpeg`, `audio/wav`, `audio/ogg`
     - Images: `image/jpeg`, `image/png`
     - Documents: `application/pdf`

---

## 2. Standard Error Format

All error responses return structured JSON with an HTTP error status code:

```json
{
  "detail": {
    "code": "<error_code_string>",
    "message": "<human_readable_explanation>"
  }
}
```

### Standard Error Codes
| HTTP Status | Error Code | Description |
|:---|:---|:---|
| `400` | `unsupported_mime_type` | Uploaded file MIME type is not allowed or magic bytes do not match claimed MIME type. |
| `400` | `invalid_audio_mime` | The audio extraction endpoint received a MIME type outside its allowlist. |
| `400` | `file_too_large` | File size exceeds the 10 MB limit. |
| `400` | `invalid_kind` | Attachment `kind` is not one of `voice`, `image`, `document`. |
| `400` | `invalid_language` | Language parameter is not one of `en`, `hi`, `gu`. |
| `400` | `empty_file` | Uploaded file contains 0 bytes. |
| `401` | `unauthorized` | Missing, expired, or invalid Bearer JWT token. |
| `403` | `forbidden` | User is not permitted to perform action (e.g., deleting another user's attachment without supervisor role). |
| `404` | `patient_not_found` | `patient_id` specified does not exist in the database. |
| `404` | `attachment_not_found` | `attachment_id` does not exist in the database. |
| `422` | `stt_failed` | Speech-to-text transcription service failed or audio was unintelligible. |
| `422` | `extraction_failed` | Automated field extraction or structuring failed; fall back to manual entry. |
| `429` | `rate_limited` | Rate limit exceeded for transcription or extraction. A numeric provider `Retry-After` value is forwarded when available. |

---

## 3. Endpoints Specification

### 3.1. POST `/api/extract/audio`
Transcribes spoken audio and extracts the CBAC fields explicitly stated in the transcript. Supports English, Hindi, and Gujarati, including mixed speech. Unmentioned or invalid values remain `null`.

- **Method**: `POST`
- **Content-Type**: `multipart/form-data`
- **Authentication**: `Bearer <JWT>`
- **Request Form Fields**:
  - `file` (binary, required): Spoken consultation audio file. Must match `audio/*` allowlist and magic bytes. Max size: 10 MB.
  - `language` (string, optional): Transcription hint. Allowed values are `"en"` (default), `"hi"`, and `"gu"`. For mixed speech, use the dominant language.
  - `patient_id` (string, optional): Associated patient identifier (e.g. `"P-1001"`). After successful extraction, the backend attempts to store the audio as a `voice` attachment. If storage succeeds, `attachment_id` contains its ID. If storage fails, the extraction still returns `200` with `attachment_id: null` and a warning. If the ID is omitted, `attachment_id` is `null`.
- **Response**: `200 OK`
  ```json
  {
    "transcript_or_text": "Patient is a 52-year-old female attending community screening. She states she has never smoked and does not drink alcohol. Blood pressure measured at 138/88 mmHg. Random blood sugar is 126 mg/dL. She mentions experiencing mild breathlessness when climbing stairs.",
    "fields": {
      "age": 52,
      "gender": "female",
      "smoking_history": "never",
      "alcohol_use": "never",
      "physical_activity": null,
      "waist_circumference": null,
      "systolic_bp": 138.0,
      "diastolic_bp": 88.0,
      "blood_glucose": 126.0,
      "height": null,
      "weight": null,
      "bmi": null,
      "family_history_diabetes": null,
      "family_history_hypertension": null,
      "family_history_heart_disease": null,
      "prev_diabetes": null,
      "prev_hypertension": null,
      "prev_cvd": null,
      "on_bp_medication": null,
      "symptoms": "Mild breathlessness when climbing stairs",
      "notes": null
    },
    "missing_fields": [
      "physical_activity",
      "waist_circumference",
      "height",
      "weight",
      "bmi",
      "family_history_diabetes",
      "family_history_hypertension",
      "family_history_heart_disease",
      "prev_diabetes",
      "prev_hypertension",
      "prev_cvd",
      "on_bp_medication"
    ],
    "warnings": [],
    "attachment_id": 42
  }
  ```
- `missing_fields` contains every null field except `symptoms` and `notes`, which are optional free text. The backend validates each extracted field independently and adds a warning for invalid values it clears. BMI is populated only when the speaker states it.
- **Fallback Rule for Frontend**
  Keep manual entry available after upload errors. For `stt_failed`, `extraction_failed`, `rate_limited`, or a `5xx` response, display a non-blocking warning and open the manual form. For `file_too_large` or invalid audio, allow a new recording or manual entry.

---

### 3.2. POST `/api/patients/{patient_id}/attachments`
Uploads a file attachment (voice note, photo of prescription/lab report, or PDF document) linked to a patient.

- **Method**: `POST`
- **Content-Type**: `multipart/form-data`
- **Authentication**: `Bearer <JWT>`
- **URL Parameter**: `patient_id` (string, required)
- **Request Form Fields**:
  - `file` (binary, required): Binary file to attach. Max 10 MB.
  - `kind` (string, required): One of `"voice"`, `"image"`, or `"document"`.
  - `note` (string, optional): Clinical description or memo.
- **Response**: `201 Created`
  ```json
  {
    "id": 42,
    "patient_id": "P-1001",
    "kind": "image",
    "original_filename": "prescription_scan.jpg",
    "mime_type": "image/jpeg",
    "size_bytes": 245812,
    "note": "Prescription from CHC visit on 15 Nov",
    "created_at": "2026-11-22T10:15:30",
    "uploaded_by": "ASHA001"
  }
  ```

---

### 3.3. GET `/api/patients/{patient_id}/attachments`
Lists all attachments uploaded for a given patient, ordered by creation date descending.

- **Method**: `GET`
- **Authentication**: `Bearer <JWT>`
- **URL Parameter**: `patient_id` (string, required)
- **Response**: `200 OK`
  ```json
  [
    {
      "id": 42,
      "patient_id": "P-1001",
      "kind": "image",
      "original_filename": "prescription_scan.jpg",
      "mime_type": "image/jpeg",
      "size_bytes": 245812,
      "note": "Prescription from CHC visit on 15 Nov",
      "created_at": "2026-11-22T10:15:30",
      "uploaded_by": "ASHA001"
    },
    {
      "id": 41,
      "patient_id": "P-1001",
      "kind": "voice",
      "original_filename": "intake_recording.wav",
      "mime_type": "audio/wav",
      "size_bytes": 1048576,
      "note": "Voice screening intake audio",
      "created_at": "2026-11-22T10:10:00",
      "uploaded_by": "ASHA001"
    }
  ]
  ```

---

### 3.4. GET `/api/attachments/{attachment_id}`
Streams the binary content of the attachment file.

- **Method**: `GET`
- **Authentication**: `Bearer <JWT>`
- **URL Parameter**: `attachment_id` (integer, required)
- **Response**: `200 OK`
  - **Headers**:
    - `Content-Type`: MIME type of the file (e.g. `image/jpeg`, `application/pdf`, `audio/wav`)
    - `Content-Disposition`: `inline; filename="prescription_scan.jpg"` (sanitized)
    - `X-Content-Type-Options`: `nosniff`
  - **Body**: Raw binary stream

---

### 3.5. DELETE `/api/attachments/{attachment_id}`
Deletes an attachment file from disk storage and removes its metadata row from the database. Restricted to the uploader or a supervisor.

- **Method**: `DELETE`
- **Authentication**: `Bearer <JWT>`
- **URL Parameter**: `attachment_id` (integer, required)
- **Response**: `200 OK`
  ```json
  {
    "message": "Attachment deleted successfully",
    "id": 42
  }
  ```

---

## 4. Locked CBAC Fields Specification (`CBACExtractedFields`)

The response includes all 21 CBAC keys in `fields`. Each value is nullable. Populated values must validate against the ranges and allowed literals below.

| Field Name | Type | Allowed Values / Sane Range | Description |
|:---|:---|:---|:---|
| `age` | `Integer` | `1` to `120` years | Age in complete years |
| `gender` | `String` (Literal) | `"female"`, `"male"`, `"other"` (case-insensitive) | Patient biological sex / gender identity |
| `smoking_history` | `String` (Literal) | `"never"`, `"former"`, `"current"`, `"no_info"` | Tobacco smoking history |
| `alcohol_use` | `String` (Literal) | `"never"`, `"occasional"`, `"regular"` | Frequency of alcohol consumption |
| `physical_activity` | `String` (Literal) | `"low"`, `"moderate"`, `"high"` | Physical activity level |
| `waist_circumference` | `Float` | `40.0` to `200.0` cm | Waist circumference |
| `systolic_bp` | `Float` | `50.0` to `260.0` mmHg | Systolic Blood Pressure |
| `diastolic_bp` | `Float` | `30.0` to `180.0` mmHg (`< systolic_bp`) | Diastolic Blood Pressure |
| `blood_glucose` | `Float` | `40.0` to `600.0` mg/dL | Capillary Random Blood Glucose (RBS) |
| `height` | `Float` | `50.0` to `250.0` cm | Height in centimeters |
| `weight` | `Float` | `10.0` to `300.0` kg | Weight in kilograms |
| `bmi` | `Float` | `10.0` to `75.0` kg/m² | Body Mass Index |
| `family_history_diabetes` | `String` (Literal) | `"yes"`, `"no"` | Family history of diabetes |
| `family_history_hypertension` | `String` (Literal) | `"yes"`, `"no"` | Family history of hypertension |
| `family_history_heart_disease` | `String` (Literal) | `"yes"`, `"no"` | Family history of heart disease |
| `prev_diabetes` | `String` (Literal) | `"yes"`, `"no"` | Prior diagnosed diabetes |
| `prev_hypertension` | `String` (Literal) | `"yes"`, `"no"` | Prior diagnosed hypertension |
| `prev_cvd` | `String` (Literal) | `"yes"`, `"no"` | Prior cardiovascular event / heart disease |
| `on_bp_medication` | `String` (Literal) | `"yes"`, `"no"` | Currently taking anti-hypertensive medication |
| `symptoms` | `String` | Free text / comma-separated | Patient reported symptoms |
| `notes` | `String` | Free text | Screening or clinical notes |

*Note: `heart_rate` and `cigarettes_per_day` are excluded from `CBACExtractedFields` because they are not fields on the current CBAC screening intake form or database model.*

---

## 5. cURL Request Examples

### 5.1. Extract Audio
```bash
curl -X POST "http://localhost:8000/api/extract/audio" \
  -H "Authorization: Bearer <TOKEN>" \
  -F "file=@consultation.wav;type=audio/wav" \
  -F "language=en" \
  -F "patient_id=P-1001"
```

### 5.2. Upload Patient Attachment (Image)
```bash
curl -X POST "http://localhost:8000/api/patients/P-1001/attachments" \
  -H "Authorization: Bearer <TOKEN>" \
  -F "file=@prescription.jpg;type=image/jpeg" \
  -F "kind=image" \
  -F "note=Prescription from Primary Health Centre"
```

### 5.3. List Patient Attachments
```bash
curl -X GET "http://localhost:8000/api/patients/P-1001/attachments" \
  -H "Authorization: Bearer <TOKEN>"
```

### 5.4. Download / Stream Attachment
```bash
curl -X GET "http://localhost:8000/api/attachments/42" \
  -H "Authorization: Bearer <TOKEN>" \
  --output downloaded_attachment.jpg
```

### 5.5. Delete Attachment
```bash
curl -X DELETE "http://localhost:8000/api/attachments/42" \
  -H "Authorization: Bearer <TOKEN>"
```
