from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models import Patient, Screening, Prediction, SyncRecord, FollowUp, User
from app.core.dependencies import require_supervisor
from app.schemas.dashboard import DashboardOverview, RecentScreening

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

@router.get("/overview", response_model=DashboardOverview)
def get_dashboard_overview(db: Session = Depends(get_db), current_user: User = Depends(require_supervisor)):
    patients_screened = db.query(Screening).count()
    high_screening_risk = db.query(Prediction).filter(Prediction.risk_level == 'High').count()
    followups_pending = db.query(FollowUp).filter(FollowUp.status == 'pending').count()
    pending_sync = db.query(SyncRecord).filter(SyncRecord.sync_status == 'pending').count()
    
    recent = db.query(Screening).order_by(Screening.screening_date.desc()).limit(5).all()
    
    recent_list = []
    for s in recent:
        recent_list.append(RecentScreening(
            screening_id=s.screening_id,
            patient_id=s.patient_id,
            asha_user_id=s.asha_user_id,
            screening_date=s.screening_date
        ))
        
    return DashboardOverview(
        patients_screened=patients_screened,
        high_screening_risk=high_screening_risk,
        followups_pending=followups_pending,
        pending_sync=pending_sync,
        recent_screenings=recent_list
    )
