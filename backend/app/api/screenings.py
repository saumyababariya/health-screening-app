from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from app.db.database import get_db
from app.models import Screening, Patient, User
from app.core.dependencies import require_asha, get_current_user
import uuid
import datetime
from app.schemas.screening import ScreeningCreate, ScreeningResponse

router = APIRouter(prefix="/screenings", tags=["screenings"])

def validate_idempotent_screening(existing: Screening, incoming: ScreeningCreate) -> None:
    """
    Validates that an incoming screening submission with an existing client_transaction_id
    matches the already-persisted screening record.

    Raises HTTP 409 Conflict if:
    1. The transaction ID was previously registered for a different patient_id.
    2. Any client-modifiable persisted field differs materially from the existing record.
    """
    # 1. Ownership conflict check: patient_id
    if existing.patient_id != incoming.patient_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Transaction ID already associated with another patient"
        )

    # Comparison helpers
    def _diff_num(v1, v2, tol: float = 0.01) -> bool:
        if v1 is None and v2 is None:
            return False
        if v1 is None or v2 is None:
            return True
        try:
            return abs(float(v1) - float(v2)) > tol
        except (ValueError, TypeError):
            return True

    def _diff_int(v1, v2) -> bool:
        if v1 is None and v2 is None:
            return False
        if v1 is None or v2 is None:
            return True
        try:
            return int(v1) != int(v2)
        except (ValueError, TypeError):
            return True

    def _diff_str(v1, v2) -> bool:
        s1 = v1.strip().lower() if isinstance(v1, str) else v1
        s2 = v2.strip().lower() if isinstance(v2, str) else v2
        if s1 == "":
            s1 = None
        if s2 == "":
            s2 = None
        if s1 is None and s2 is None:
            return False
        if s1 is None or s2 is None:
            return True
        return s1 != s2

    def _diff_text(v1, v2) -> bool:
        s1 = v1.strip() if isinstance(v1, str) else v1
        s2 = v2.strip() if isinstance(v2, str) else v2
        if s1 == "":
            s1 = None
        if s2 == "":
            s2 = None
        if s1 is None and s2 is None:
            return False
        if s1 is None or s2 is None:
            return True
        return s1 != s2

    # 2. Material difference checks across every client-modifiable persisted screening field
    has_conflict = (
        _diff_int(existing.age, incoming.age) or
        _diff_str(existing.gender, incoming.gender) or
        _diff_num(existing.systolic_bp, incoming.systolic_bp) or
        _diff_num(existing.diastolic_bp, incoming.diastolic_bp) or
        _diff_num(existing.blood_glucose, incoming.blood_glucose) or
        _diff_num(existing.height, incoming.height) or
        _diff_num(existing.weight, incoming.weight) or
        _diff_num(existing.bmi, incoming.bmi) or
        _diff_num(existing.waist_circumference, incoming.waist_circumference) or
        _diff_str(existing.smoking_history, incoming.smoking_history) or
        _diff_str(existing.alcohol_use, incoming.alcohol_use) or
        _diff_str(existing.physical_activity, incoming.physical_activity) or
        _diff_str(existing.tobacco_type, incoming.tobacco_type) or
        _diff_str(existing.tobacco_usage_history, incoming.tobacco_usage_history) or
        _diff_text(existing.tobacco_other_type, incoming.tobacco_other_type) or
        _diff_str(existing.alcohol_type, incoming.alcohol_type) or
        _diff_str(existing.alcohol_usage_history, incoming.alcohol_usage_history) or
        _diff_text(existing.alcohol_other_type, incoming.alcohol_other_type) or
        _diff_str(existing.family_history_diabetes, incoming.family_history_diabetes) or
        _diff_str(existing.family_history_hypertension, incoming.family_history_hypertension) or
        _diff_str(existing.family_history_heart_disease, incoming.family_history_heart_disease) or
        _diff_str(existing.prev_diabetes, incoming.prev_diabetes) or
        _diff_str(existing.prev_hypertension, incoming.prev_hypertension) or
        _diff_str(existing.prev_cvd, incoming.prev_cvd) or
        _diff_str(existing.on_bp_medication, incoming.on_bp_medication) or
        _diff_text(existing.symptoms, incoming.symptoms) or
        _diff_text(existing.notes, incoming.notes)
    )

    if has_conflict:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Transaction ID already associated with a materially different screening payload"
        )


@router.post("", response_model=ScreeningResponse, status_code=status.HTTP_201_CREATED)
def create_screening(screening: ScreeningCreate, db: Session = Depends(get_db), current_user: User = Depends(require_asha)):
    patient = db.query(Patient).filter(Patient.patient_id == screening.patient_id).first()
    if not patient:
        raise HTTPException(status_code=400, detail="Invalid patient_id")

    # Step 6G/6I: Idempotent screening resolution by client_transaction_id
    if screening.client_transaction_id:
        existing = db.query(Screening).filter(Screening.client_transaction_id == screening.client_transaction_id).first()
        if existing:
            validate_idempotent_screening(existing, screening)
            is_adult = existing.age is not None and existing.age >= 18
            resp = ScreeningResponse.from_orm(existing)
            resp.prediction_eligible = is_adult
            return resp
        
    while True:
        sid = f"S-{uuid.uuid4().hex[:12]}"
        if not db.query(Screening).filter(Screening.screening_id == sid).first():
            break
    
    db_screening = Screening(
        screening_id=sid,
        client_transaction_id=screening.client_transaction_id,
        patient_id=screening.patient_id,
        asha_user_id=current_user.user_id,
        screening_date=datetime.datetime.utcnow(),
        age=screening.age,
        gender=screening.gender,
        smoking_history=screening.smoking_history,
        alcohol_use=screening.alcohol_use,
        physical_activity=screening.physical_activity,
        tobacco_type=screening.tobacco_type,
        tobacco_usage_history=screening.tobacco_usage_history,
        tobacco_other_type=screening.tobacco_other_type,
        alcohol_type=screening.alcohol_type,
        alcohol_usage_history=screening.alcohol_usage_history,
        alcohol_other_type=screening.alcohol_other_type,
        waist_circumference=screening.waist_circumference,
        systolic_bp=screening.systolic_bp,
        diastolic_bp=screening.diastolic_bp,
        blood_glucose=screening.blood_glucose,
        height=screening.height,
        weight=screening.weight,
        bmi=screening.bmi,
        family_history_diabetes=screening.family_history_diabetes,
        family_history_hypertension=screening.family_history_hypertension,
        family_history_heart_disease=screening.family_history_heart_disease,
        prev_diabetes=screening.prev_diabetes,
        prev_hypertension=screening.prev_hypertension,
        prev_cvd=screening.prev_cvd,
        on_bp_medication=screening.on_bp_medication,
        symptoms=screening.symptoms,
        notes=screening.notes
    )
    
    db.add(db_screening)
    try:
        db.commit()
        db.refresh(db_screening)
    except IntegrityError:
        db.rollback()
        # Handle concurrent race: if client_transaction_id uniqueness collision, retrieve winning record
        if screening.client_transaction_id:
            existing = db.query(Screening).filter(Screening.client_transaction_id == screening.client_transaction_id).first()
            if existing:
                validate_idempotent_screening(existing, screening)
                is_adult = existing.age is not None and existing.age >= 18
                resp = ScreeningResponse.from_orm(existing)
                resp.prediction_eligible = is_adult
                return resp
        raise HTTPException(status_code=400, detail="Database constraints failed")
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail="Database constraints failed")
    
    # Evaluate under-18
    is_adult = False
    if db_screening.age is not None and db_screening.age >= 18:
        is_adult = True
        
    resp = ScreeningResponse.from_orm(db_screening)
    resp.prediction_eligible = is_adult
    
    return resp

@router.get("/{screening_id}", response_model=ScreeningResponse)
def get_screening(screening_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    db_screening = db.query(Screening).filter(Screening.screening_id == screening_id).first()
    if not db_screening:
        raise HTTPException(status_code=404, detail="Screening not found")
        
    resp = ScreeningResponse.from_orm(db_screening)
    
    # Calculate eligibility
    is_adult = False
    if db_screening.age is not None and db_screening.age >= 18:
        is_adult = True
    resp.prediction_eligible = is_adult
    return resp
