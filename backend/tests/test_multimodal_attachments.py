"""
Unit and Integration Tests for Multimodal Groundwork & Attachments
Covers:
1. Pydantic validation of CBACExtractedFields (valid, all-None, range checks, literal checks, relational BP check).
2. Field-by-field lenient validation helper (validate_lenient) setting invalid fields to null with warnings,
   and nulling diastolic BP when diastolic >= systolic without failing the object.
3. Attachment upload with magic bytes verification, MIME parameter stripping, 10 MB limit.
4. Absence of stored_filename in all API responses.
5. Download streaming with X-Content-Type-Options: nosniff and sanitized filename.
6. Authorization on delete: uploader and supervisor allowed; non-uploader ASHA gets 403 Forbidden.
7. Audio extraction with mocked Groq requests, validation, and attachment persistence.
8. Fresh database table creation test confirming Attachment table creates properly via Base.metadata.create_all.
"""
import io
import json

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect

from app.schemas.cbac import CBACExtractedFields
from app.api import extraction as extraction_api
from app.services import audio_pipeline, storage
from app.services.storage import MAX_FILE_SIZE_BYTES, clean_mime_type, validate_magic_bytes
from app.db.database import Base
from app.models import Attachment, User
from app.core import security


# ---------------------------------------------------------------------------
# 1. CBACExtractedFields & Lenient Validation Unit Tests
# ---------------------------------------------------------------------------

def test_cbac_extracted_fields_empty_valid():
    """All fields are optional; empty instantiation must validate with all None."""
    fields = CBACExtractedFields()
    assert fields.age is None
    assert fields.systolic_bp is None
    assert fields.diastolic_bp is None
    assert fields.gender is None
    assert fields.smoking_history is None


def test_cbac_extracted_fields_valid_complete():
    """A realistic complete payload must validate successfully."""
    payload = {
        "age": 48,
        "gender": "female",
        "smoking_history": "never",
        "alcohol_use": "never",
        "physical_activity": "moderate",
        "waist_circumference": 82.0,
        "systolic_bp": 134.0,
        "diastolic_bp": 86.0,
        "blood_glucose": 118.0,
        "height": 156.0,
        "weight": 62.0,
        "bmi": 25.5,
        "family_history_diabetes": "no",
        "family_history_hypertension": "yes",
        "family_history_heart_disease": "no",
        "prev_diabetes": "no",
        "prev_hypertension": "no",
        "prev_cvd": "no",
        "on_bp_medication": "no",
        "symptoms": "Mild fatigue",
        "notes": "Community screening",
    }
    extracted = CBACExtractedFields(**payload)
    assert extracted.age == 48
    assert extracted.systolic_bp == 134.0
    assert extracted.diastolic_bp == 86.0
    assert extracted.gender == "female"


@pytest.mark.parametrize("invalid_field,invalid_val", [
    ("age", 0),
    ("age", 125),
    ("systolic_bp", 40.0),
    ("systolic_bp", 280.0),
    ("diastolic_bp", 25.0),
    ("diastolic_bp", 195.0),
    ("blood_glucose", 35.0),
    ("blood_glucose", 650.0),
    ("waist_circumference", 35.0),
    ("waist_circumference", 220.0),
    ("height", 45.0),
    ("height", 260.0),
    ("weight", 5.0),
    ("weight", 350.0),
    ("bmi", 8.0),
    ("bmi", 85.0),
])
def test_cbac_extracted_fields_out_of_range_fails_strict(invalid_field, invalid_val):
    """Out-of-range numerical values must raise ValidationError in strict mode."""
    with pytest.raises(ValidationError):
        CBACExtractedFields(**{invalid_field: invalid_val})


def test_cbac_extracted_fields_diastolic_exceeding_systolic_fails_strict():
    """Diastolic blood pressure must be strictly less than systolic BP in strict mode."""
    with pytest.raises(ValidationError) as exc:
        CBACExtractedFields(systolic_bp=120.0, diastolic_bp=130.0)
    assert "Diastolic BP" in str(exc.value)


def test_validate_lenient_field_by_field_recovery():
    """
    Lenient validation salvages valid fields, sets invalid fields to None with warnings,
    and nulls diastolic BP when diastolic >= systolic without failing the object.
    """
    raw = {
        "age": 150,  # invalid (out of range)
        "gender": "female",  # valid
        "systolic_bp": 130.0,  # valid
        "diastolic_bp": 140.0,  # >= systolic! Must be nulled with warning
        "blood_glucose": 110.0,  # valid
        "alcohol_use": "daily_drinker",  # invalid literal
        "smoking_history": "never",  # valid
    }

    fields, warnings = CBACExtractedFields.validate_lenient(raw)

    # Valid fields are preserved
    assert fields.gender == "female"
    assert fields.systolic_bp == 130.0
    assert fields.blood_glucose == 110.0
    assert fields.smoking_history == "never"

    # Out-of-range or invalid fields become None
    assert fields.age is None
    assert fields.alcohol_use is None
    assert fields.diastolic_bp is None  # nulled due to diastolic >= systolic rule!

    # Warnings record each issue
    assert any("age" in w for w in warnings)
    assert any("alcohol_use" in w for w in warnings)
    assert any("Diastolic BP" in w and "strictly less" in w for w in warnings)


# ---------------------------------------------------------------------------
# Magic bytes and MIME parameter unit tests
# ---------------------------------------------------------------------------

def test_clean_mime_type_strips_parameters():
    assert clean_mime_type("audio/webm;codecs=opus") == "audio/webm"
    assert clean_mime_type("audio/ogg; codecs=opus") == "audio/ogg"
    assert clean_mime_type("audio/wav; charset=utf-8") == "audio/wav"
    assert clean_mime_type("image/jpeg; charset=binary") == "image/jpeg"
    assert clean_mime_type("application/pdf") == "application/pdf"


def test_validate_magic_bytes_detection():
    # Valid signatures
    assert validate_magic_bytes(b"\xff\xd8\xff\xe0JFIF", "image/jpeg")
    assert validate_magic_bytes(b"\x89PNG\r\n\x1a\n\x00\x00", "image/png")
    assert validate_magic_bytes(b"%PDF-1.5 test", "application/pdf")
    assert validate_magic_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt ", "audio/wav")
    assert validate_magic_bytes(b"OggS\x00\x02", "audio/ogg")
    assert validate_magic_bytes(b"\x1a\x45\xdf\xa3\x9f", "audio/webm")
    assert validate_magic_bytes(b"ID3\x03\x00\x00", "audio/mpeg")
    assert validate_magic_bytes(b"\xff\xfb\x90\x44", "audio/mpeg")
    assert validate_magic_bytes(b"\x00\x00\x00\x20ftypM4A ", "audio/mp4")

    # Mismatches
    assert not validate_magic_bytes(b"PLAIN TEXT DATA", "image/jpeg")
    assert not validate_magic_bytes(b"%PDF-1.4", "image/png")
    assert not validate_magic_bytes(b"\xff\xd8\xff", "application/pdf")
    assert not validate_magic_bytes(b"RIFF\x00\x00\x00\x00AVI ", "audio/wav")


# ---------------------------------------------------------------------------
# Integration Test Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def test_patient(client, asha_headers):
    """Creates a patient via POST /api/patients and returns patient_id."""
    res = client.post(
        "/api/patients",
        json={"name": "Multimodal Patient", "age": 45, "gender": "female"},
        headers=asha_headers,
    )
    assert res.status_code == 201, res.text
    return res.json()["patient_id"]


@pytest.fixture
def second_asha_headers(TestingSessionLocal, client):
    """Creates a second active ASHA worker and returns her auth headers."""
    db = TestingSessionLocal()
    try:
        user = db.query(User).filter(User.username == "asha002").first()
        if not user:
            user = User(
                user_id="ASHA002",
                username="asha002",
                name="Second ASHA Worker",
                password_hash=security.get_password_hash("asha123"),
                role="ASHA",
            )
            db.add(user)
            db.commit()
    finally:
        db.close()

    res = client.post("/api/auth/login", json={"username": "asha002", "password": "asha123"})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


# ---------------------------------------------------------------------------
# 2. Attachment Endpoints Integration Tests
# ---------------------------------------------------------------------------

def test_upload_attachment_valid_image(client, asha_headers, test_patient):
    """Valid image attachment upload succeeds with 201 and omits stored_filename."""
    file_bytes = b"\xff\xd8\xff\xe0\x00\x10JFIF" + b"\x00" * 100
    files = {"file": ("test_prescription.jpg", io.BytesIO(file_bytes), "image/jpeg")}
    data = {"kind": "image", "note": "Physical prescription scan"}

    res = client.post(
        f"/api/patients/{test_patient}/attachments",
        files=files,
        data=data,
        headers=asha_headers,
    )
    assert res.status_code == 201, res.text
    meta = res.json()
    assert meta["patient_id"] == test_patient
    assert meta["kind"] == "image"
    assert meta["original_filename"] == "test_prescription.jpg"
    assert meta["mime_type"] == "image/jpeg"
    assert meta["size_bytes"] == len(file_bytes)
    assert meta["note"] == "Physical prescription scan"
    assert "id" in meta
    # stored_filename must NOT be exposed in API responses
    assert "stored_filename" not in meta


def test_upload_attachment_mime_parameter_stripping(client, asha_headers, test_patient):
    """MIME types with parameters (e.g. audio/webm;codecs=opus) must be accepted."""
    webm_bytes = b"\x1a\x45\xdf\xa3" + b"\x00" * 50
    files = {"file": ("recording.webm", io.BytesIO(webm_bytes), "audio/webm;codecs=opus")}
    data = {"kind": "voice"}

    res = client.post(
        f"/api/patients/{test_patient}/attachments",
        files=files,
        data=data,
        headers=asha_headers,
    )
    assert res.status_code == 201, res.text
    meta = res.json()
    assert meta["mime_type"] == "audio/webm"


def test_upload_attachment_magic_bytes_mismatch_rejected(client, asha_headers, test_patient):
    """File content not matching claimed MIME type must be rejected with unsupported_mime_type."""
    fake_png = b"THIS IS NOT A PNG FILE"
    files = {"file": ("fake.png", io.BytesIO(fake_png), "image/png")}
    data = {"kind": "image"}

    res = client.post(
        f"/api/patients/{test_patient}/attachments",
        files=files,
        data=data,
        headers=asha_headers,
    )
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "unsupported_mime_type"


def test_upload_attachment_oversized_rejected(client, asha_headers, test_patient):
    """Files exceeding 10 MB limit are rejected with 400."""
    oversized = b"\xff\xd8\xff" + b"A" * (MAX_FILE_SIZE_BYTES + 100)
    files = {"file": ("large.jpg", io.BytesIO(oversized), "image/jpeg")}
    data = {"kind": "image"}

    res = client.post(
        f"/api/patients/{test_patient}/attachments",
        files=files,
        data=data,
        headers=asha_headers,
    )
    assert res.status_code == 400
    assert res.json()["detail"]["code"] == "file_too_large"


def test_download_attachment_headers_and_nosniff(client, asha_headers, test_patient):
    """Downloads must include X-Content-Type-Options: nosniff and sanitized filename."""
    pdf_bytes = b"%PDF-1.4\n%stream\n%%EOF"
    files = {"file": ("report;unsafe<>name.pdf", io.BytesIO(pdf_bytes), "application/pdf")}
    data = {"kind": "document"}

    up_res = client.post(
        f"/api/patients/{test_patient}/attachments",
        files=files,
        data=data,
        headers=asha_headers,
    )
    assert up_res.status_code == 201
    att_id = up_res.json()["id"]

    dl_res = client.get(
        f"/api/attachments/{att_id}",
        headers=asha_headers,
    )
    assert dl_res.status_code == 200
    assert dl_res.content == pdf_bytes
    assert dl_res.headers["X-Content-Type-Options"] == "nosniff"
    assert "report_unsafe__name.pdf" in dl_res.headers.get("content-disposition", "")


def test_delete_authorization_restricted_to_uploader_or_supervisor(
    client, asha_headers, second_asha_headers, sup_headers, test_patient
):
    """
    Restricts delete to uploader or supervisor role.
    Another ASHA worker attempting to delete gets 403 Forbidden.
    """
    # 1. ASHA001 uploads attachment
    img_bytes = b"\xff\xd8\xff\xe0" + b"\x00" * 50
    files = {"file": ("photo.jpg", io.BytesIO(img_bytes), "image/jpeg")}
    data = {"kind": "image"}
    up_res = client.post(
        f"/api/patients/{test_patient}/attachments",
        files=files,
        data=data,
        headers=asha_headers,
    )
    att_id = up_res.json()["id"]

    # 2. ASHA002 (different ASHA) attempts delete -> 403 Forbidden
    del_forbidden = client.delete(
        f"/api/attachments/{att_id}",
        headers=second_asha_headers,
    )
    assert del_forbidden.status_code == 403
    assert del_forbidden.json()["detail"]["code"] == "forbidden"

    # 3. Supervisor attempts delete -> 200 OK
    del_sup = client.delete(
        f"/api/attachments/{att_id}",
        headers=sup_headers,
    )
    assert del_sup.status_code == 200

    # 4. Attachment is confirmed deleted
    get_res = client.get(f"/api/attachments/{att_id}", headers=asha_headers)
    assert get_res.status_code == 404


# ---------------------------------------------------------------------------
# 3. Voice extraction through the endpoint with mocked Groq HTTP requests
# ---------------------------------------------------------------------------

WAV_DATA = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 50
TRANSCRIPT = "Age fifty-three, female, blood pressure one forty-two over eighty-six."


@pytest.fixture
def groq_mock(monkeypatch):
    requests = []
    responses = [
        httpx.Response(200, json={"text": TRANSCRIPT}),
        httpx.Response(200, json={
            "choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
                "age": 53, "gender": "female", "systolic_bp": 142, "diastolic_bp": 86,
            })}}],
        }),
    ]

    def respond(request):
        requests.append(request)
        response = responses[len(requests) - 1]
        if isinstance(response, Exception):
            raise response
        return response

    monkeypatch.delenv("GROQ_STT_MODEL", raising=False)
    monkeypatch.delenv("GROQ_EXTRACTION_MODEL", raising=False)
    monkeypatch.setattr(audio_pipeline, "create_groq_client", lambda: httpx.AsyncClient(
        base_url="https://api.groq.com/openai/v1", transport=httpx.MockTransport(respond)
    ))
    return requests, responses


def post_audio(client, headers, *, filename="clip.wav", mime="audio/wav", audio=WAV_DATA, data=None):
    return client.post("/api/extract/audio", headers=headers, data=data, files={"file": (filename, audio, mime)})


def test_extract_audio_partial_extraction(client, asha_headers, groq_mock):
    result = post_audio(client, asha_headers)
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["transcript_or_text"] == TRANSCRIPT
    assert set(body) == {"transcript_or_text", "fields", "missing_fields", "warnings", "attachment_id"}
    expected = dict.fromkeys(CBACExtractedFields.model_fields)
    expected.update(age=53, gender="female", systolic_bp=142, diastolic_bp=86)
    assert body["fields"] == expected
    assert set(body["missing_fields"]) == {
        name for name, value in expected.items() if value is None and name not in {"notes", "symptoms"}
    }
    assert body["warnings"] == []
    assert body["attachment_id"] is None

    requests, _ = groq_mock
    assert [request.url.path for request in requests] == [
        "/openai/v1/audio/transcriptions", "/openai/v1/chat/completions",
    ]
    assert b'name="language"\r\n\r\nen' in requests[0].content
    assert b"whisper-large-v3" in requests[0].content
    assert b'filename="recording.wav"' in requests[0].content
    chat = json.loads(requests[1].content)
    assert chat["model"] == "openai/gpt-oss-20b"
    assert chat["messages"][1] == {"role": "user", "content": TRANSCRIPT}
    output = chat["response_format"]["json_schema"]
    assert output["strict"] is True
    schema = output["schema"]
    assert schema["additionalProperties"] is False
    assert set(schema["required"]) == set(expected)
    for field_schema in schema["properties"].values():
        assert {"type": "null"} in field_schema["anyOf"]
        assert "default" not in field_schema


@pytest.mark.parametrize("language, mime, filename, audio", [
    ("hi", "audio/webm;codecs=opus", "voice.webm", b"\x1a\x45\xdf\xa3" + b"\x00" * 50),
    ("gu", "audio/mp4;codecs=mp4a.40.2", "voice.m4a", b"\x00\x00\x00\x18ftyp" + b"\x00" * 50),
])
def test_extract_audio_language_and_mime(client, asha_headers, groq_mock, language, mime, filename, audio):
    result = post_audio(client, asha_headers, filename=filename, mime=mime, audio=audio, data={"language": language})
    assert result.status_code == 200, result.text
    request = groq_mock[0][0]
    assert f'name="language"\r\n\r\n{language}'.encode() in request.content
    assert f'Content-Type: {mime.split(";")[0]}\r\n'.encode() in request.content
    assert b"voice." not in request.content


def test_extract_audio_model_overrides(client, asha_headers, groq_mock, monkeypatch):
    monkeypatch.setenv("GROQ_STT_MODEL", "whisper-large-v3-turbo")
    monkeypatch.setenv("GROQ_EXTRACTION_MODEL", "openai/gpt-oss-120b")

    result = post_audio(client, asha_headers)

    assert result.status_code == 200
    requests, _ = groq_mock
    assert b"whisper-large-v3-turbo" in requests[0].content
    assert json.loads(requests[1].content)["model"] == "openai/gpt-oss-120b"


def test_extract_audio_invalid_fields_are_nulled_independently(client, asha_headers, groq_mock):
    groq_mock[1][1] = httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({
        "age": 151, "blood_glucose": 112, "symptoms": ["unexpected"], "on_bp_medication": "unrecognized",
    })}}]})
    result = post_audio(client, asha_headers)
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["fields"]["blood_glucose"] == 112
    assert body["fields"]["age"] is None
    assert body["fields"]["symptoms"] is None
    assert {"age", "on_bp_medication"} <= set(body["missing_fields"])
    assert "symptoms" not in body["missing_fields"]
    assert len(body["warnings"]) == 3
    assert "unrecognized" not in result.text


@pytest.mark.parametrize("content", ["{broken", "null", "[]"])
def test_extract_audio_malformed_llm_json(client, asha_headers, groq_mock, content):
    groq_mock[1][1] = httpx.Response(200, json={"choices": [{"message": {"content": content}}]})
    result = post_audio(client, asha_headers)
    assert result.status_code == 422
    assert result.json()["detail"]["code"] == "extraction_failed"


@pytest.mark.parametrize("response", [
    httpx.Response(500, text="provider internal detail"),
    httpx.Response(200, json={"text": "   "}),
    httpx.ReadTimeout("provider internal detail"),
])
def test_extract_audio_stt_failure(client, asha_headers, groq_mock, response):
    groq_mock[1][0] = response
    result = post_audio(client, asha_headers)
    assert result.status_code == 422
    assert result.json()["detail"]["code"] == "stt_failed"
    assert "provider internal detail" not in result.text
    assert len(groq_mock[0]) == 1


def test_extract_audio_missing_key(client, asha_headers, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    result = post_audio(client, asha_headers)
    assert result.status_code == 422
    assert result.json()["detail"]["code"] == "stt_failed"


@pytest.mark.parametrize("stage", [0, 1])
def test_extract_audio_rate_limit(client, asha_headers, groq_mock, stage):
    groq_mock[1][stage] = httpx.Response(429, headers={"Retry-After": "3"})
    result = post_audio(client, asha_headers)
    assert result.status_code == 429
    assert result.json()["detail"]["code"] == "rate_limited"
    assert result.headers["Retry-After"] == "3"
    assert len(groq_mock[0]) == stage + 1


@pytest.mark.parametrize("kind", ["language", "size", "mime", "magic", "empty", "patient"])
def test_extract_audio_invalid_input_skips_provider(client, asha_headers, groq_mock, kind):
    inputs = {
        "language": ({"data": {"language": "fr"}}, "invalid_language"),
        "mime": ({"mime": "image/png"}, "invalid_audio_mime"),
        "magic": ({"audio": b"wrong header"}, "unsupported_mime_type"),
        "empty": ({"audio": b""}, "empty_file"),
        "patient": ({"data": {"patient_id": "missing"}}, "patient_not_found"),
    }
    if kind == "size":
        kwargs, code = {"audio": WAV_DATA.ljust(MAX_FILE_SIZE_BYTES + 1, b"\0")}, "file_too_large"
    else:
        kwargs, code = inputs[kind]
    result = post_audio(client, asha_headers, **kwargs)
    assert result.status_code == (404 if kind == "patient" else 400)
    assert result.json()["detail"]["code"] == code
    assert groq_mock[0] == []


def test_extract_audio_saves_voice_attachment(client, asha_headers, test_patient, groq_mock, monkeypatch, tmp_path):
    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    result = post_audio(client, asha_headers, data={"patient_id": test_patient})
    assert result.status_code == 200, result.text
    attachment_id = result.json()["attachment_id"]
    metadata = client.get(f"/api/patients/{test_patient}/attachments", headers=asha_headers).json()
    assert [(item["id"], item["kind"]) for item in metadata] == [(attachment_id, "voice")]
    download = client.get(f"/api/attachments/{attachment_id}", headers=asha_headers)
    assert download.content == WAV_DATA
    assert test_patient.encode() not in groq_mock[0][0].content


def test_extract_audio_storage_failure_still_returns_fields(client, asha_headers, test_patient, groq_mock, monkeypatch):
    def failed_save(*args):
        raise OSError("private disk path")

    monkeypatch.setattr(extraction_api, "save_file", failed_save)
    result = post_audio(client, asha_headers, data={"patient_id": test_patient})
    assert result.status_code == 200, result.text
    assert result.json()["fields"]["age"] == 53
    assert result.json()["attachment_id"] is None
    assert any("could not be saved" in warning for warning in result.json()["warnings"])
    assert "private disk path" not in result.text


def test_extract_audio_failed_database_commit_cleans_up_file(
    client, asha_headers, test_patient, groq_mock, monkeypatch, tmp_path, TestingSessionLocal
):
    def failed_commit(session):
        raise RuntimeError("failed commit")

    monkeypatch.setattr(storage, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(TestingSessionLocal.class_, "commit", failed_commit)
    result = post_audio(client, asha_headers, data={"patient_id": test_patient})
    assert result.status_code == 200, result.text
    assert result.json()["attachment_id"] is None
    assert list(tmp_path.iterdir()) == []
    assert client.get(f"/api/patients/{test_patient}/attachments", headers=asha_headers).json() == []


# ---------------------------------------------------------------------------
# 4. Database Table Creation Test (Fresh Database)
# ---------------------------------------------------------------------------

def test_attachment_table_created_on_fresh_database():
    """
    Confirms Attachment table is registered on Base and is created identically
    to all other tables on a fresh SQLite database via Base.metadata.create_all.
    """
    fresh_engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=fresh_engine)

    inspector = inspect(fresh_engine)
    tables = inspector.get_table_names()
    assert "attachments" in tables
    assert "patients" in tables
    assert "users" in tables

    cols = {c["name"]: c for c in inspector.get_columns("attachments")}
    expected_cols = [
        "id", "patient_id", "kind", "original_filename", "stored_filename",
        "mime_type", "size_bytes", "note", "created_at", "uploaded_by"
    ]
    for col_name in expected_cols:
        assert col_name in cols, f"Column {col_name} missing from attachments table"

    fresh_engine.dispose()
