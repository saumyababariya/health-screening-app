"""
Pydantic Schemas for Patient Attachments
"""
from datetime import datetime
from typing import Optional, Literal
from pydantic import BaseModel, Field


AttachmentKind = Literal["voice", "image", "document"]


class AttachmentMetadataResponse(BaseModel):
    """Metadata response for uploaded patient attachments. stored_filename is excluded from public API responses."""
    id: int = Field(..., description="Unique attachment database identifier")
    patient_id: Optional[str] = Field(None, description="Associated patient ID")
    kind: str = Field(..., description="Attachment category: voice, image, or document")
    original_filename: str = Field(..., description="Original filename uploaded by client")
    mime_type: str = Field(..., description="MIME media type")
    size_bytes: int = Field(..., description="File size in bytes")
    note: Optional[str] = Field(None, description="Optional clinical note or description")
    created_at: datetime = Field(..., description="UTC creation timestamp")
    uploaded_by: Optional[str] = Field(None, description="User ID of uploader")

    class Config:
        from_attributes = True
