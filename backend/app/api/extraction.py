"""Authenticated audio-to-CBAC endpoint."""

from contextlib import suppress
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.database import get_db
from app.models import Attachment, Patient, User
from app.schemas.cbac import AudioExtractionResponse
from app.services.audio_pipeline import run_audio_pipeline, validate_audio_input
from app.services.groq_api import AudioPipelineError
from app.services.storage import MAX_FILE_SIZE_BYTES, MIME_EXTENSION_MAP, delete_file, save_file

router = APIRouter(prefix="/extract", tags=["extraction"])

PIPELINE_ERROR_STATUSES = {
    "stt_failed": 422,
    "extraction_failed": 422,
    "rate_limited": 429,
}


def _save_voice_attachment(
    db: Session, patient_id: str, uploader_id: str, content: bytes, mime_type: str, filename: str, language: str
) -> int | None:
    stored_filename = None
    try:
        stored_filename = save_file(content, mime_type, filename)
        attachment = Attachment(
            patient_id=patient_id,
            kind="voice",
            original_filename=filename,
            stored_filename=stored_filename,
            mime_type=mime_type,
            size_bytes=len(content),
            note=f"Voice recording for automated CBAC extraction ({language.upper()})",
            created_at=datetime.now(timezone.utc),
            uploaded_by=uploader_id,
        )
        db.add(attachment)
        db.flush()
        attachment_id = attachment.id
        db.commit()
        return attachment_id
    except Exception:
        with suppress(SQLAlchemyError):
            db.rollback()
        if stored_filename is not None:
            with suppress(OSError):
                delete_file(stored_filename)
        return None


@router.post(
    "/audio",
    response_model=AudioExtractionResponse,
    status_code=status.HTTP_200_OK,
    summary="Extract CBAC fields from a voice recording",
)
async def extract_audio_cbac(
    file: UploadFile = File(..., description="Audio recording of a patient screening"),
    language: str | None = Form("en", description="Spoken language code (en, hi, or gu)"),
    patient_id: str | None = Form(None, description="Optional patient ID to persist as attachment"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AudioExtractionResponse:
    content = await file.read(MAX_FILE_SIZE_BYTES + 1)
    try:
        mime_type, lang = validate_audio_input(content, file.content_type, language)
        if patient_id and db.scalar(select(Patient.id).where(Patient.patient_id == patient_id)) is None:
            raise HTTPException(404, detail={"code": "patient_not_found", "message": "Patient not found."})
        result = await run_audio_pipeline(content, mime_type, lang)
    except AudioPipelineError as error:
        raise HTTPException(
            status_code=PIPELINE_ERROR_STATUSES.get(error.code, 400),
            detail={"code": error.code, "message": str(error)},
            headers={"Retry-After": error.retry_after} if error.retry_after is not None else None,
        ) from None

    if patient_id:
        filename = file.filename or f"recording{MIME_EXTENSION_MAP[mime_type]}"
        result.attachment_id = _save_voice_attachment(
            db, patient_id, current_user.user_id, content, mime_type, filename, lang
        )
        if result.attachment_id is None:
            result.warnings.append("Screening fields were extracted, but the voice attachment could not be saved.")
    return result
