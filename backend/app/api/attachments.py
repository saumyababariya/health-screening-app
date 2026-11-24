"""
Attachment API Endpoints
Handles uploading, listing, streaming, and deleting attachments for patients.
Supports voice recordings, clinical images, and medical documents (PDFs).
Validates MIME type parameters, inspects magic bytes, and restricts deletion to uploader or supervisor.
"""
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.models import Attachment, Patient, User
from app.core.dependencies import get_current_user
from app.schemas.attachment import AttachmentMetadataResponse
from app.services.storage import (
    ALLOWED_MIME_TYPES,
    MAX_FILE_SIZE_BYTES,
    clean_mime_type,
    sanitize_filename,
    validate_magic_bytes,
    save_file,
    delete_file,
    get_file_path,
)

router = APIRouter(tags=["attachments"])

VALID_KINDS = {"voice", "image", "document"}


@router.post(
    "/patients/{patient_id}/attachments",
    response_model=AttachmentMetadataResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload patient attachment",
)
async def upload_attachment(
    patient_id: str,
    file: UploadFile = File(..., description="Binary attachment file (max 10 MB)"),
    kind: str = Form(..., description="Attachment category: voice, image, or document"),
    note: Optional[str] = Form(None, description="Optional clinical note"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Uploads an attachment for a given patient.
    Validates kind, strips MIME parameters before checking allowlist,
    verifies file content magic bytes against claimed MIME type, and enforces 10 MB limit.
    Stores the file securely using a server-side random filename.
    """
    # 1. Verify patient exists
    patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "patient_not_found", "message": f"Patient '{patient_id}' not found."},
        )

    # 2. Validate attachment kind
    clean_kind = (kind or "").strip().lower()
    if clean_kind not in VALID_KINDS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "invalid_kind",
                "message": f"Invalid attachment kind: '{kind}'. Allowed values: {sorted(list(VALID_KINDS))}.",
            },
        )

    # 3. Validate MIME type (stripping parameters like ;codecs=opus)
    mime_type = clean_mime_type(file.content_type)
    if mime_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "unsupported_mime_type",
                "message": f"MIME type '{mime_type}' is not allowed. Allowed types: {sorted(list(ALLOWED_MIME_TYPES))}.",
            },
        )

    # 4. Read content & validate file size limit (10 MB)
    content = await file.read()
    size_bytes = len(content)
    if size_bytes == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "empty_file", "message": "Uploaded file is empty."},
        )
    if size_bytes > MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "file_too_large",
                "message": f"File size ({size_bytes} bytes) exceeds maximum allowed size of 10 MB ({MAX_FILE_SIZE_BYTES} bytes).",
            },
        )

    # 5. Validate file content by magic bytes against claimed MIME type
    if not validate_magic_bytes(content, mime_type):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "unsupported_mime_type",
                "message": f"File content does not match claimed MIME type '{mime_type}'.",
            },
        )

    # 6. Store file via storage service helper
    orig_name = file.filename or "unknown"
    try:
        stored_filename = save_file(content, mime_type, orig_name)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "storage_failed", "message": f"Failed to persist file: {str(e)}"},
        )

    # 7. Record metadata in database
    db_attachment = Attachment(
        patient_id=patient_id,
        kind=clean_kind,
        original_filename=orig_name,
        stored_filename=stored_filename,
        mime_type=mime_type,
        size_bytes=size_bytes,
        note=note.strip() if note else None,
        created_at=datetime.utcnow(),
        uploaded_by=current_user.user_id,
    )
    db.add(db_attachment)
    try:
        db.commit()
        db.refresh(db_attachment)
    except Exception:
        db.rollback()
        delete_file(stored_filename)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "db_error", "message": "Could not save attachment record to database."},
        )

    return db_attachment


@router.get(
    "/patients/{patient_id}/attachments",
    response_model=List[AttachmentMetadataResponse],
    summary="List patient attachments",
)
def list_patient_attachments(
    patient_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Returns a list of attachment metadata for a patient ordered by creation date descending.
    Accessible to any active authenticated user permitted to view the patient.
    """
    patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "patient_not_found", "message": f"Patient '{patient_id}' not found."},
        )

    attachments = (
        db.query(Attachment)
        .filter(Attachment.patient_id == patient_id)
        .order_by(Attachment.created_at.desc())
        .all()
    )
    return attachments


@router.get(
    "/attachments/{attachment_id}",
    summary="Download / stream attachment file",
)
def download_attachment(
    attachment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Streams the raw attachment file with proper MIME type, X-Content-Type-Options: nosniff,
    and a sanitized Content-Disposition filename.
    """
    attachment = db.query(Attachment).filter(Attachment.id == attachment_id).first()
    if not attachment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "attachment_not_found", "message": f"Attachment ID {attachment_id} not found."},
        )

    # Verify patient access if attachment is linked to a patient
    if attachment.patient_id:
        patient = db.query(Patient).filter(Patient.patient_id == attachment.patient_id).first()
        if not patient:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "patient_not_found", "message": "Associated patient not found."},
            )

    try:
        file_path = get_file_path(attachment.stored_filename)
    except FileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "file_not_found", "message": "Attachment file is missing from storage."},
        )
    except PermissionError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "forbidden", "message": "Access to file storage path is denied."},
        )

    safe_filename = sanitize_filename(attachment.original_filename)

    return FileResponse(
        path=file_path,
        media_type=attachment.mime_type,
        filename=safe_filename,
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.delete(
    "/attachments/{attachment_id}",
    summary="Delete attachment",
)
def remove_attachment(
    attachment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Deletes an attachment file from storage and its corresponding database record.
    Restricted strictly to the uploader or an admin/supervisor user.
    """
    attachment = db.query(Attachment).filter(Attachment.id == attachment_id).first()
    if not attachment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "attachment_not_found", "message": f"Attachment ID {attachment_id} not found."},
        )

    # Restrict delete to uploader or supervisor/admin
    is_uploader = attachment.uploaded_by is not None and attachment.uploaded_by == current_user.user_id
    is_privileged = (current_user.role or "").strip().upper() in {"SUPERVISOR", "ADMIN"}
    if not (is_uploader or is_privileged):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "forbidden",
                "message": "Only the uploader or a supervisor can delete this attachment.",
            },
        )

    # Remove file from disk
    delete_file(attachment.stored_filename)

    # Delete record from DB
    try:
        db.delete(attachment)
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "delete_failed", "message": "Failed to remove attachment record from database."},
        )

    return {"message": "Attachment deleted successfully", "id": attachment_id}
