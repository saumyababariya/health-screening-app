from sqlalchemy import Column, Integer, String, Float, Text, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from datetime import datetime
from app.db.database import Base

class Prediction(Base):
    __tablename__ = "predictions"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    prediction_id = Column(String, unique=True, nullable=False, index=True)
    screening_id = Column(String, ForeignKey("screenings.screening_id"), nullable=False)
    disease = Column(String, nullable=False)
    risk_level = Column(String, nullable=False)
    probability = Column(Float, nullable=True)
    contributing_factors = Column(Text, nullable=True)
    model_version = Column(String, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    screening = relationship("Screening", back_populates="predictions")
