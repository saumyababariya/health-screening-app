from enum import Enum
from typing import Optional
from datetime import datetime
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models import Patient, Screening, SyncRecord, FollowUp, User
from app.core.dependencies import require_supervisor
from app.schemas.dashboard import (
    DashboardOverview,
    RecentScreening,
    PatientPriorityListResponse,
)
from app.services.patient_priority import (
    get_high_risk_patient_count,
    get_patient_priority_list,
)

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


class RiskLevelFilter(str, Enum):
    HIGH = "High"
    MEDIUM = "Medium"
    LOW = "Low"
    UNASSESSED = "Unassessed"


class DiseaseFilter(str, Enum):
    DIABETES = "diabetes"
    HYPERTENSION = "hypertension"
    CARDIOVASCULAR = "cardiovascular"


class DiseaseRiskFilter(str, Enum):
    HIGH = "High"
    MEDIUM = "Medium"
    LOW = "Low"


class DatePresetFilter(str, Enum):
    TODAY = "today"
    THIS_WEEK = "this_week"
    ALL = "all"


@router.get("/overview", response_model=DashboardOverview)
def get_dashboard_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supervisor),
):
    patients_screened = db.query(Screening).count()
    # Corrected high-risk metric: counts distinct patients whose latest completed
    # screening contains at least one High disease prediction.
    high_screening_risk = get_high_risk_patient_count(db)
    followups_pending = db.query(FollowUp).filter(FollowUp.status == "pending").count()
    pending_sync = db.query(SyncRecord).filter(SyncRecord.sync_status == "pending").count()
    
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


@router.get("/patients", response_model=PatientPriorityListResponse)
def get_dashboard_patients(
    skip: int = Query(0, ge=0, description="Number of patients to skip"),
    limit: int = Query(20, ge=1, le=100, description="Maximum number of patients to return"),
    risk_level: Optional[RiskLevelFilter] = Query(None, description="Filter by overall risk level"),
    disease: Optional[DiseaseFilter] = Query(None, description="Filter by disease condition"),
    disease_risk: Optional[DiseaseRiskFilter] = Query(None, description="Filter by disease-specific risk level"),
    date_preset: Optional[DatePresetFilter] = Query(None, description="Filter by screening date preset (today, this_week, all)"),
    date_from: Optional[datetime] = Query(None, description="Explicit start datetime bound for screening date"),
    date_to: Optional[datetime] = Query(None, description="Explicit end datetime bound for screening date"),
    q: Optional[str] = Query(None, max_length=100, description="Search query matching patient name or ID"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supervisor),
):
    """
    Supervisor-only endpoint returning clinic patients ordered deterministically
    by risk priority:
    1. High Risk (latest screening has at least one High disease prediction)
    2. Medium Risk (no High, at least one Medium disease prediction)
    3. Low Risk (no High, no Medium, at least one Low disease prediction)
    4. Unassessed (patients with no screening or no predictions)

    Secondary ordering: latest screening_date descending (nulls last), then patient_id ascending.

    Supports optional query filters:
    - risk_level: High, Medium, Low, Unassessed
    - disease: diabetes, hypertension, cardiovascular
    - disease_risk: High, Medium, Low
    - date_preset: today, this_week, all
    - date_from, date_to: explicit screening datetime bounds
    - q: case-insensitive substring search on patient name or internal patient ID
    """
    try:
        items, total = get_patient_priority_list(
            db,
            skip=skip,
            limit=limit,
            risk_level=risk_level.value if risk_level else None,
            disease=disease.value if disease else None,
            disease_risk=disease_risk.value if disease_risk else None,
            date_preset=date_preset.value if date_preset else None,
            date_from=date_from,
            date_to=date_to,
            q=q,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    return PatientPriorityListResponse(
        total=total,
        skip=skip,
        limit=limit,
        patients=items,
    )

