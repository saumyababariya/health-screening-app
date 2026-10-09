from pydantic import BaseModel, validator
from typing import Optional
from datetime import datetime

class PredictionBase(BaseModel):
    disease: str
    risk_level: str
    probability: Optional[float] = None
    contributing_factors: Optional[str] = None
    model_version: Optional[str] = None

class PredictionCreate(PredictionBase):
    screening_id: str
    
    @validator('disease')
    def validate_disease(cls, v):
        allowed = ['diabetes', 'hypertension', 'cardiovascular']
        if v not in allowed:
            raise ValueError(f"disease must be one of {allowed}")
        return v
        
    @validator('risk_level')
    def validate_risk_level(cls, v):
        allowed = ['Low', 'Medium', 'High']
        if v not in allowed:
            raise ValueError(f"risk_level must be one of {allowed}")
        return v

class PredictionResponse(PredictionBase):
    prediction_id: str
    screening_id: str
    created_at: datetime
    
    class Config:
        from_attributes = True
