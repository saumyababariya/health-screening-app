from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from app.db.database import Base

class FollowUp(Base):
    __tablename__ = "follow_ups"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    follow_up_id = Column(String, unique=True, nullable=False, index=True)
    patient_id = Column(String, ForeignKey("patients.patient_id"), nullable=False)
    screening_id = Column(String, ForeignKey("screenings.screening_id"), nullable=False)
    assigned_to = Column(String, ForeignKey("users.user_id"), nullable=True)
    status = Column(String, nullable=False)
    priority = Column(String, nullable=False)
    reason = Column(Text, nullable=True)
    due_date = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    patient = relationship("Patient", back_populates="follow_ups")
    screening = relationship("Screening", back_populates="follow_ups")
    assigned_user = relationship("User", back_populates="follow_ups")
