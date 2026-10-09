from pydantic import BaseModel, root_validator, validator
from typing import Optional, List
from datetime import datetime
from app.schemas.prediction import PredictionResponse

class ScreeningBase(BaseModel):
    patient_id: str
    age: Optional[int] = None
    gender: Optional[str] = None
    
    smoking_history: str
    alcohol_use: str
    physical_activity: str
    
    waist_circumference: Optional[float] = None
    systolic_bp: Optional[float] = None
    diastolic_bp: Optional[float] = None
    blood_glucose: Optional[float] = None
    height: Optional[float] = None
    weight: Optional[float] = None
    bmi: Optional[float] = None
    
    family_history_diabetes: str
    family_history_hypertension: str
    family_history_heart_disease: str
    
    prev_diabetes: str
    prev_hypertension: str
    prev_cvd: str
    on_bp_medication: str
    
    symptoms: Optional[str] = None
    notes: Optional[str] = None

    @validator('smoking_history')
    def validate_smoking(cls, v):
        allowed = ['never', 'former', 'current', 'no_info']
        if v not in allowed:
            raise ValueError(f"smoking_history must be one of {allowed}")
        return v
        
    @validator('on_bp_medication')
    def validate_bp_meds(cls, v):
        if v not in ['yes', 'no']:
            raise ValueError("on_bp_medication must be 'yes' or 'no'")
        return v

class ScreeningCreate(ScreeningBase):
    pass
    
class ScreeningResponse(ScreeningBase):
    asha_user_id: str
    screening_id: str
    status: str
    created_at: datetime
    updated_at: datetime
    prediction_eligible: bool = True
    predictions: List[PredictionResponse] = []

    class Config:
        from_attributes = True
