from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime

class RecentScreening(BaseModel):
    screening_id: str
    patient_id: str
    asha_user_id: str
    screening_date: datetime
    
class DashboardOverview(BaseModel):
    patients_screened: int
    high_screening_risk: int
    followups_pending: int
    pending_sync: int
    recent_screenings: List[RecentScreening]

class DiseaseRiskSummary(BaseModel):
    hypertension: Optional[str] = None
    diabetes: Optional[str] = None
    cardiovascular: Optional[str] = None

class PatientPriorityItem(BaseModel):
    patient_id: str
    name: Optional[str] = None
    age: Optional[int] = None
    gender: Optional[str] = None
    latest_screening_id: Optional[str] = None
    latest_screening_date: Optional[datetime] = None
    disease_risks: DiseaseRiskSummary
    overall_risk_level: str
    has_prediction: bool

class PatientPriorityListResponse(BaseModel):
    total: int
    skip: int
    limit: int
    patients: List[PatientPriorityItem]
