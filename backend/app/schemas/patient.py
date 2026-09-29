from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime
from app.schemas.screening import ScreeningResponse

class PatientBase(BaseModel):
    name: Optional[str] = None
    age: Optional[int] = None
    gender: Optional[str] = None

class PatientCreate(PatientBase):
    pass

class PatientResponse(PatientBase):
    patient_id: str
    created_at: datetime
    
    class Config:
        from_attributes = True

class PatientHistoryResponse(PatientResponse):
    screenings: List[ScreeningResponse] = []
