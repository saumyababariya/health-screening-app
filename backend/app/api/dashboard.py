from enum import Enum
from typing import Optional
from datetime import datetime
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import func, distinct
from app.db.database import get_db
from app.models import Patient, Screening, SyncRecord, FollowUp, User, Prediction
from app.core.dependencies import require_supervisor
from app.schemas.dashboard import (
    DashboardOverview,
    RecentScreening,
    AshaWorkerActivityItem,
    PatientPriorityListResponse,
)
from app.services.patient_priority import (
    get_high_risk_patient_count,
    get_followups_due_count,
    get_completed_followups_count,
    get_patient_priority_list,
    CANONICAL_DISEASES,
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
    high_screening_risk = get_high_risk_patient_count(db)
    
    # Canonical shared follow-up calculation:
    # Patients whose latest completed screening has at least one High disease prediction,
    # excluding any screenings with a completed follow-up record.
    followups_pending = get_followups_due_count(db)
    followups_completed = get_completed_followups_count(db)
    pending_sync = db.query(SyncRecord).filter(SyncRecord.sync_status == "pending").count()
    
    recent = db.query(Screening).order_by(Screening.screening_date.desc()).limit(5).all()
    
    recent_list = []
    for s in recent:
        recent_list.append(RecentScreening(
            screening_id=s.screening_id,
            patient_id=s.patient_id,
            asha_user_id=s.asha_user_id or "Unassigned",
            screening_date=s.screening_date
        ))

    # Real ASHA worker screening activity aggregated from database
    asha_users = db.query(User).filter(User.role == "ASHA").all()
    user_names = {u.user_id: u.name for u in asha_users}

    distinct_ashas = [r[0] for r in db.query(Screening.asha_user_id).filter(Screening.asha_user_id.isnot(None)).distinct().all()]
    all_asha_ids = sorted(set(user_names.keys()).union(distinct_ashas))

    asha_activity = []
    for aid in all_asha_ids:
        sc_cnt = db.query(Screening).filter(Screening.asha_user_id == aid).count()
        # High risk screenings performed by this ASHA worker
        hr_cnt = (
            db.query(func.count(distinct(Screening.patient_id)))
            .join(Prediction, Prediction.screening_id == Screening.screening_id)
            .filter(
                Screening.asha_user_id == aid,
                Prediction.risk_level == "High",
                Prediction.disease.in_(CANONICAL_DISEASES)
            )
            .scalar() or 0
        )
        fu_cnt = get_followups_due_count(db, asha_user_id=aid)
        w_name = user_names.get(aid) or f"ASHA Worker ({aid})"
        asha_activity.append(AshaWorkerActivityItem(
            user_id=aid,
            name=w_name,
            screened_count=sc_cnt,
            high_risk_count=hr_cnt,
            followups_count=fu_cnt
        ))
        
    return DashboardOverview(
        patients_screened=patients_screened,
        high_screening_risk=high_screening_risk,
        followups_pending=followups_pending,
        followups_completed=followups_completed,
        pending_sync=pending_sync,
        recent_screenings=recent_list,
        asha_activity=asha_activity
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

