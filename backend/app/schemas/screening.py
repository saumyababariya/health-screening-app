from pydantic import BaseModel, root_validator, validator
from typing import Optional, List
from datetime import datetime
from app.schemas.prediction import PredictionResponse

class ScreeningBase(BaseModel):
    patient_id: str
    client_transaction_id: Optional[str] = None
    age: Optional[int] = None
    gender: Optional[str] = None
    
    smoking_history: str
    alcohol_use: str
    physical_activity: str

    tobacco_type: Optional[str] = None
    tobacco_usage_history: Optional[str] = None
    tobacco_other_type: Optional[str] = None
    alcohol_type: Optional[str] = None
    alcohol_usage_history: Optional[str] = None
    alcohol_other_type: Optional[str] = None

    @root_validator(pre=True)
    def harmonize_lifestyle_fields(cls, values):
        if not isinstance(values, dict):
            return values
        # Harmonize tobacco_usage_history <-> smoking_history
        t_hist = values.get("tobacco_usage_history")
        s_hist = values.get("smoking_history")
        if t_hist:
            norm_t = str(t_hist).strip().lower()
            if norm_t in ("no info", "no_info"):
                values["smoking_history"] = "no_info"
            else:
                values["smoking_history"] = norm_t
        elif s_hist:
            norm_s = str(s_hist).strip().lower()
            if norm_s in ("no info", "no_info"):
                values["smoking_history"] = "no_info"
                values["tobacco_usage_history"] = "No Info"
            else:
                values["smoking_history"] = norm_s
                values["tobacco_usage_history"] = s_hist

        # Harmonize alcohol_usage_history <-> alcohol_use
        a_hist = values.get("alcohol_usage_history")
        a_use = values.get("alcohol_use")
        if a_hist:
            norm_a = str(a_hist).strip().lower()
            if norm_a in ("no info", "no_info"):
                values["alcohol_use"] = "no_info"
            else:
                values["alcohol_use"] = norm_a
        elif a_use:
            norm_au = str(a_use).strip().lower()
            if norm_au in ("no info", "no_info"):
                values["alcohol_usage_history"] = "No Info"
            else:
                values["alcohol_usage_history"] = a_use

        return values
    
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
        if v is not None:
            v = str(v).strip().lower()
            if v in ('no info', 'no_info'):
                v = 'no_info'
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
