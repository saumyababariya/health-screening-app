"""
Attachment SQLAlchemy Model
Stores metadata for multimodal attachments (voice, image, documents).
"""
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from app.db.database import Base


class Attachment(Base):
    __tablename__ = "attachments"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    patient_id = Column(String, ForeignKey("patients.patient_id"), nullable=True, index=True)
    kind = Column(String, nullable=False)  # 'voice', 'image', 'document'
    original_filename = Column(String, nullable=False)
    stored_filename = Column(String, unique=True, nullable=False, index=True)
    mime_type = Column(String, nullable=False)
    size_bytes = Column(Integer, nullable=False)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    uploaded_by = Column(String, ForeignKey("users.user_id"), nullable=True)

    patient = relationship("Patient", back_populates="attachments")
    user = relationship("User", foreign_keys=[uploaded_by])
