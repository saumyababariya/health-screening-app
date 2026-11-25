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

class PatientResolveRequest(PatientBase):
    identity_reference: str

class PatientResponse(PatientBase):
    patient_id: str
    created_at: datetime
    
    class Config:
        from_attributes = True

class PatientListItemResponse(PatientBase):
    patient_id: str
    created_at: datetime
    screening_count: int = 0
    latest_screening_date: Optional[datetime] = None
    attachment_count: int = 0
    highest_risk: Optional[str] = "Unassessed"
    status_note: Optional[str] = None

    class Config:
        from_attributes = True

class PatientListResponse(BaseModel):
    items: List[PatientListItemResponse]
    total: int
    page: int
    limit: int
    total_pages: int

class AshaDashboardOverview(BaseModel):
    total_patients: int
    screened_today: int
    high_risk_count: int
    followups_due: int
    recent_patients: List[PatientListItemResponse]
    attention_required: List[PatientListItemResponse]

class PatientHistoryResponse(PatientResponse):
    screenings: List[ScreeningResponse] = []
