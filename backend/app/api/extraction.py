"""
Voice / Audio Multimodal Extraction Stub Endpoint
Handles POST /api/extract/audio.
Validates input audio (MIME parameters stripped, magic bytes verified),
checks language, optionally persists voice attachment, and returns a realistic
PARTIAL extraction: ~8 fields filled, remaining fields null, non-empty missing_fields,
and warnings reflecting unmentioned fields without invented values.
"""
from typing import Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models import Attachment, Patient, User
from app.core.dependencies import get_current_user
from app.schemas.cbac import CBACExtractedFields, AudioExtractionResponse
from app.services.storage import (
    AUDIO_MIME_TYPES,
    MAX_FILE_SIZE_BYTES,
    clean_mime_type,
    validate_magic_bytes,
    save_file,
    delete_file,
)

router = APIRouter(prefix="/extract", tags=["extraction"])

SUPPORTED_LANGUAGES = {"en", "hi", "gu"}


# Realistic simulated transcripts representing partial consultation intake
TRANSCRIPT_TEMPLATES = {
    "en": (
        "Patient is a 52-year-old female attending community screening. "
        "She states she has never smoked and does not drink alcohol. "
        "Blood pressure measured at 138/88 mmHg. Random blood sugar is 126 mg/dL. "
        "She mentions experiencing mild breathlessness when climbing stairs."
    ),
    "hi": (
        "मरीज 52 वर्ष की महिला हैं जो स्वास्थ्य जांच के लिए आई हैं। "
        "उन्होंने बताया कि वे कभी धूम्रपान नहीं करतीं और शराब नहीं पीती हैं। "
        "रक्तचाप 138/88 mmHg मापा गया और रैंडम ब्लड शुगर 126 mg/dL है। "
        "सीढ़ियां चढ़ते समय हल्की सांस फूलने की तकलीफ बताई।"
    ),
    "gu": (
        "દર્દી 52 વર્ષના મહિલા છે જે આરોગ્ય તપાસ માટે આવ્યા છે. "
        "તેમણે જણાવ્યું કે તેઓ ક્યારેય ધૂમ્રપાન કરતા નથી અને દારૂ પીતા નથી. "
        "બ્લડ પ્રેશર 138/88 mmHg નોંધાયું અને રેન્ડમ બ્લડ ગ્લુકોઝ 126 mg/dL છે. "
        "પગથિયાં ચડતી વખતે થોડો શ્વાસ ચડતો હોવાનું જણાવ્યું."
    ),
}

# Exactly 8 fields populated from transcript; remaining 11 fields are explicitly None
PARTIAL_CBAC_FIELDS = {
    "age": 52,
    "gender": "female",
    "smoking_history": "never",
    "alcohol_use": "never",
    "systolic_bp": 138.0,
    "diastolic_bp": 88.0,
    "blood_glucose": 126.0,
    "symptoms": "Mild breathlessness when climbing stairs",
    "physical_activity": None,
    "waist_circumference": None,
    "height": None,
    "weight": None,
    "bmi": None,
    "family_history_diabetes": None,
    "family_history_hypertension": None,
    "family_history_heart_disease": None,
    "prev_diabetes": None,
    "prev_hypertension": None,
    "prev_cvd": None,
    "on_bp_medication": None,
    "notes": None,
}

UNMENTIONED_FIELDS = [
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
    "on_bp_medication",
]


@router.post(
    "/audio",
    response_model=AudioExtractionResponse,
    status_code=status.HTTP_200_OK,
    summary="Extract CBAC fields from voice recording (Stub)",
)
async def extract_audio_cbac(
    file: UploadFile = File(..., description="Audio recording of patient screening consultation"),
    language: Optional[str] = Form("en", description="Spoken language: 'en', 'hi', or 'gu'"),
    patient_id: Optional[str] = Form(None, description="Optional patient ID to persist as attachment"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Multimodal Groundwork STUB for Audio Extraction.
    Accepts audio file and language code, strips MIME parameters,
    verifies magic bytes, enforces size limits, optionally persists attachment,
    and returns a realistic partial extraction (~8 fields, non-empty missing_fields, warnings).
    """
    # 1. Validate language
    lang = (language or "en").strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "invalid_language",
                "message": f"Language '{language}' is not supported. Supported languages: {sorted(list(SUPPORTED_LANGUAGES))}.",
            },
        )

    # 2. Validate audio MIME type (stripping parameters e.g. 'audio/webm;codecs=opus')
    mime_type = clean_mime_type(file.content_type)
    if mime_type not in AUDIO_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "invalid_audio_mime",
                "message": f"MIME type '{mime_type}' is not an allowed audio format. Allowed audio formats: {sorted(list(AUDIO_MIME_TYPES))}.",
            },
        )

    # 3. Read content and validate file size (max 10 MB)
    content = await file.read()
    size_bytes = len(content)
    if size_bytes == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "empty_file", "message": "Audio file is empty."},
        )
    if size_bytes > MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "file_too_large",
                "message": f"Audio file size ({size_bytes} bytes) exceeds the 10 MB limit ({MAX_FILE_SIZE_BYTES} bytes).",
            },
        )

    # 4. Validate audio container magic bytes
    if not validate_magic_bytes(content, mime_type):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "unsupported_mime_type",
                "message": f"File content does not match claimed audio MIME type '{mime_type}'.",
            },
        )

    # 5. If patient_id is provided, verify patient and store voice attachment
    attachment_id = None
    if patient_id:
        patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
        if not patient:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "patient_not_found", "message": f"Patient '{patient_id}' not found."},
            )

        orig_name = file.filename or "recording.wav"
        try:
            stored_filename = save_file(content, mime_type, orig_name)
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={"code": "storage_failed", "message": f"Failed to persist voice attachment: {str(e)}"},
            )

        db_attachment = Attachment(
            patient_id=patient_id,
            kind="voice",
            original_filename=orig_name,
            stored_filename=stored_filename,
            mime_type=mime_type,
            size_bytes=size_bytes,
            note=f"Voice recording for automated CBAC extraction ({lang.upper()})",
            created_at=datetime.utcnow(),
            uploaded_by=current_user.user_id,
        )
        db.add(db_attachment)
        try:
            db.commit()
            db.refresh(db_attachment)
            attachment_id = db_attachment.id
        except Exception:
            db.rollback()
            delete_file(stored_filename)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={"code": "db_error", "message": "Failed to create voice attachment record."},
            )

    # 6. Build realistic partial CBAC fields
    try:
        extracted_fields, field_warnings = CBACExtractedFields.validate_lenient(PARTIAL_CBAC_FIELDS)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "extraction_failed",
                "message": f"Extracted fields failed physiological validation: {str(e)}. Fall back to manual entry.",
            },
        )

    transcript = TRANSCRIPT_TEMPLATES.get(lang, TRANSCRIPT_TEMPLATES["en"])

    warnings = [
        "Height and weight not mentioned in audio: BMI could not be calculated.",
        "Family history and prior medical history were not stated. Please complete unmentioned fields manually.",
    ]
    if field_warnings:
        warnings.extend(field_warnings)

    return AudioExtractionResponse(
        transcript_or_text=transcript,
        fields=extracted_fields,
        missing_fields=UNMENTIONED_FIELDS,
        warnings=warnings,
        attachment_id=attachment_id,
    )
