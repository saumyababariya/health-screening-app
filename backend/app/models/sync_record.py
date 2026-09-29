from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from app.db.database import Base

class SyncRecord(Base):
    __tablename__ = "sync_records"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    sync_id = Column(String, unique=True, nullable=False, index=True)
    screening_id = Column(String, ForeignKey("screenings.screening_id"), nullable=False)
    asha_user_id = Column(String, ForeignKey("users.user_id"), nullable=False)
    device_record_id = Column(String, nullable=True)
    sync_status = Column(String, nullable=False)
    attempt_count = Column(Integer, default=0)
    last_attempt_at = Column(DateTime, nullable=True)
    synced_at = Column(DateTime, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    screening = relationship("Screening", back_populates="sync_records")
    # if required, we can link user, but it's not strictly specified backward from user
