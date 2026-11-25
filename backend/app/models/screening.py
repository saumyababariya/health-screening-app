from sqlalchemy import Column, Integer, String, Float, Text, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from app.db.database import Base

class Screening(Base):
    __tablename__ = "screenings"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    screening_id = Column(String, unique=True, nullable=False, index=True)
    client_transaction_id = Column(String(64), unique=True, nullable=True, index=True)
    patient_id = Column(String, ForeignKey("patients.patient_id"), nullable=False)
    asha_user_id = Column(String, ForeignKey("users.user_id"), nullable=False)
    screening_date = Column(DateTime, nullable=False)

    age = Column(Integer, nullable=True)
    gender = Column(String, nullable=True)
    
    smoking_history = Column(String, nullable=False)
    alcohol_use = Column(String, nullable=False)
    physical_activity = Column(String, nullable=False)

    tobacco_type = Column(String, nullable=True)
    tobacco_usage_history = Column(String, nullable=True)
    tobacco_other_type = Column(String, nullable=True)
    alcohol_type = Column(String, nullable=True)
    alcohol_usage_history = Column(String, nullable=True)
    alcohol_other_type = Column(String, nullable=True)
    
    waist_circumference = Column(Float, nullable=True)
    systolic_bp = Column(Float, nullable=True)
    diastolic_bp = Column(Float, nullable=True)
    blood_glucose = Column(Float, nullable=True)
    height = Column(Float, nullable=True)
    weight = Column(Float, nullable=True)
    bmi = Column(Float, nullable=True)
    
    family_history_diabetes = Column(String, nullable=False)
    family_history_hypertension = Column(String, nullable=False)
    family_history_heart_disease = Column(String, nullable=False)
    
    prev_diabetes = Column(String, nullable=False)
    prev_hypertension = Column(String, nullable=False)
    prev_cvd = Column(String, nullable=False)
    
    on_bp_medication = Column(String, nullable=False)
    
    symptoms = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    
    status = Column(String, nullable=False, default="recorded")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    patient = relationship("Patient", back_populates="screenings")
    user = relationship("User", back_populates="screenings")
    predictions = relationship("Prediction", back_populates="screening")
    sync_records = relationship("SyncRecord", back_populates="screening")
    follow_ups = relationship("FollowUp", back_populates="screening")
