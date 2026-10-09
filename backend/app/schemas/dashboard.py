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
