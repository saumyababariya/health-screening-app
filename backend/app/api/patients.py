from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from app.db.database import get_db
from app.models import Patient, User, Screening, Prediction
from app.core.dependencies import get_current_user
import uuid
import datetime
import math
import re
from typing import Optional, List
from app.schemas.patient import (
    PatientCreate,
    PatientResponse,
    PatientHistoryResponse,
    PatientResolveRequest,
    PatientListItemResponse,
    PatientListResponse,
    AshaDashboardOverview
)

router = APIRouter(prefix="/patients", tags=["patients"])

def extract_patient_item_response(p: Patient) -> PatientListItemResponse:
    screenings = p.screenings or []
    sc = len(screenings)
    latest_date = None
    highest_risk = "Unassessed"
    status_note = "Initial assessment pending"

    if sc > 0:
        sorted_sc = sorted(screenings, key=lambda s: s.screening_date or datetime.datetime.min, reverse=True)
        latest_s = sorted_sc[0]
        latest_date = latest_s.screening_date
        preds = latest_s.predictions or []
        if preds:
            high_d = [pr.disease.capitalize() for pr in preds if pr.risk_level == "High"]
            med_d = [pr.disease.capitalize() for pr in preds if pr.risk_level == "Medium"]
            if high_d:
                highest_risk = "High"
                status_note = f"High screening risk for {', '.join(high_d)}"
            elif med_d:
                highest_risk = "Medium"
                status_note = f"Medium screening risk for {', '.join(med_d)}"
            else:
                highest_risk = "Low"
                status_note = "Low screening risk"
        else:
            status_note = "Assessment recorded"

    att_c = len(p.attachments) if p.attachments else 0
    return PatientListItemResponse(
        patient_id=p.patient_id,
        name=p.name,
        age=p.age,
        gender=p.gender,
        created_at=p.created_at,
        screening_count=sc,
        latest_screening_date=latest_date,
        attachment_count=att_c,
        highest_risk=highest_risk,
        status_note=status_note
    )

@router.get("/overview", response_model=AshaDashboardOverview)
def get_asha_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Returns authentic clinic overview for ASHA workers:
    - Real total registered patient count from SQLite
    - Genuine screened today count
    - True count of high-risk cases
    - Up to 4 genuinely recent patients
    - Up to 5 authentic high-risk patients requiring follow-up
    """
    total_patients = db.query(Patient).count()

    today_start = datetime.datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    screened_today = db.query(Screening).filter(Screening.screening_date >= today_start).count()

    # Recent patients: ordered by latest screening date if screened, or created_at
    recent_screenings = db.query(Screening).order_by(Screening.screening_date.desc()).limit(20).all()
    seen_patient_ids = set()
    recent_patients_list = []
    for s in recent_screenings:
        if s.patient_id not in seen_patient_ids and s.patient:
            seen_patient_ids.add(s.patient_id)
            recent_patients_list.append(extract_patient_item_response(s.patient))
            if len(recent_patients_list) >= 4:
                break

    # If fewer than 4 recent screenings, backfill from latest created patients
    if len(recent_patients_list) < 4:
        created_pts = db.query(Patient).order_by(Patient.created_at.desc()).limit(10).all()
        for p in created_pts:
            if p.patient_id not in seen_patient_ids:
                seen_patient_ids.add(p.patient_id)
                recent_patients_list.append(extract_patient_item_response(p))
                if len(recent_patients_list) >= 4:
                    break

    # Attention required: patients whose latest screening has High risk (canonical follow-up list)
    from app.services.patient_priority import (
        get_patient_priority_list,
        get_high_risk_patient_count,
        get_followups_due_count
    )

    high_risk_patients_data, _ = get_patient_priority_list(db, risk_level="High", limit=200)
    attention_list = []
    for item_data in high_risk_patients_data:
        p_obj = db.query(Patient).filter(Patient.patient_id == item_data["patient_id"]).first()
        if p_obj:
            attention_list.append(extract_patient_item_response(p_obj))

    high_risk_count = get_high_risk_patient_count(db)
    followups_due = get_followups_due_count(db)

    return AshaDashboardOverview(
        total_patients=total_patients,
        screened_today=screened_today,
        high_risk_count=high_risk_count,
        followups_due=followups_due,
        recent_patients=recent_patients_list,
        attention_required=attention_list
    )

@router.get("", response_model=PatientListResponse)
def list_patients(
    skip: int = Query(0, ge=0, description="Number of patients to skip"),
    limit: int = Query(20, ge=1, le=100, description="Max patients per page"),
    page: Optional[int] = Query(None, ge=1, description="Page number (1-based), overrides skip"),
    q: Optional[str] = Query(None, max_length=100, description="Search by patient ID or name"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Returns paginated patients accessible to authenticated ASHA workers and supervisors.
    Supports substring search by internal patient_id or patient name.
    Includes screening count, latest screening date, attachment count, and highest risk.
    """
    if page is not None:
        skip = (page - 1) * limit

    query = db.query(Patient)
    if q and q.strip():
        search = f"%{q.strip()}%"
        query = query.filter(
            (Patient.patient_id.ilike(search)) |
            (Patient.name.ilike(search))
        )

    total = query.count()
    limit = max(1, min(limit, 100))
    current_page = (skip // limit) + 1
    total_pages = max(1, math.ceil(total / limit)) if total > 0 else 1

    patients = query.order_by(Patient.created_at.desc()).offset(skip).limit(limit).all()

    items = [extract_patient_item_response(p) for p in patients]

    return PatientListResponse(
        items=items,
        total=total,
        page=current_page,
        limit=limit,
        total_pages=total_pages
    )

def _validate_identity_reference(raw_ref: str) -> str:
    ref = (raw_ref or "").strip()
    if not ref:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing identity_reference."
        )

    # Strictly reject raw Aadhaar (12 digits), 4-digit suffixes, or P-XXXX patient ID patterns
    digits_only = re.sub(r"\D", "", ref)
    if (len(digits_only) == 12 and len(ref.replace(" ", "").replace("-", "")) == 12) or re.match(r"^P-\d{4}$", ref, re.IGNORECASE) or ref.isdigit():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid identity_reference. Direct Aadhaar numbers or Aadhaar-derived values are strictly prohibited."
        )

    # Must follow opaque registry reference format (reg_<alphanumeric>)
    if not re.match(r"^reg_[a-zA-Z0-9_-]{8,60}$", ref):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid identity_reference format. Must be an opaque registry reference (e.g. reg_<token>)."
        )
    return ref


@router.get("/lookup", response_model=PatientResponse, status_code=status.HTTP_200_OK)
def lookup_patient_by_reference(
    identity_reference: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Read-only lookup of an existing patient by opaque identity_reference without creating a new record."""
    ref = _validate_identity_reference(identity_reference)
    existing = db.query(Patient).filter(Patient.identity_reference == ref).first()
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")
    return existing


@router.post("/resolve", response_model=PatientResponse, status_code=status.HTTP_200_OK)
def resolve_patient(
    payload: PatientResolveRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    ref = _validate_identity_reference(payload.identity_reference)

    # 1. Check if patient already exists with this identity_reference
    existing = db.query(Patient).filter(Patient.identity_reference == ref).first()
    if existing:
        return existing

    # 2. Generate unique patient_id and insert
    while True:
        pid = f"P-{uuid.uuid4().hex[:12]}"
        if not db.query(Patient).filter(Patient.patient_id == pid).first():
            break

    db_patient = Patient(
        patient_id=pid,
        identity_reference=ref,
        name=payload.name,
        age=payload.age,
        gender=payload.gender,
        created_at=datetime.datetime.utcnow()
    )
    db.add(db_patient)
    try:
        db.commit()
        db.refresh(db_patient)
        return db_patient
    except IntegrityError:
        db.rollback()
        # Concurrency race check: another transaction committed the same identity_reference
        racing_patient = db.query(Patient).filter(Patient.identity_reference == ref).first()
        if racing_patient:
            return racing_patient
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Concurrent patient resolution conflict. Please retry.")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Could not resolve patient: {str(e)}")

@router.post("", response_model=PatientResponse, status_code=status.HTTP_201_CREATED)
def create_patient(patient: PatientCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    while True:
        pid = f"P-{uuid.uuid4().hex[:12]}"
        if not db.query(Patient).filter(Patient.patient_id == pid).first():
            break
    db_patient = Patient(
        patient_id=pid,
        name=patient.name,
        age=patient.age,
        gender=patient.gender,
        created_at=datetime.datetime.utcnow()
    )
    db.add(db_patient)
    try:
        db.commit()
        db.refresh(db_patient)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail="Could not create patient")
    return db_patient

@router.get("/{patient_id}", response_model=PatientResponse)
def get_patient(patient_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return patient

@router.get("/{patient_id}/history", response_model=PatientHistoryResponse)
def get_patient_history(patient_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    # Actually relations are automatically mapped with `patient.screenings`
    # Let's order by desc
    
    # ensure ordered
    patient.screenings.sort(key=lambda s: s.screening_date, reverse=True)
    
    return patient

@router.get("/{patient_id}/screenings")
def get_patient_screenings(patient_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    screenings = sorted(patient.screenings, key=lambda s: s.screening_date, reverse=True)
    return screenings
