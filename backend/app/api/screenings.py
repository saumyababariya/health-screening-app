from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models import Screening, Patient, User
from app.core.dependencies import require_asha, get_current_user
import uuid
import datetime
from app.schemas.screening import ScreeningCreate, ScreeningResponse

router = APIRouter(prefix="/screenings", tags=["screenings"])

@router.post("", response_model=ScreeningResponse, status_code=status.HTTP_201_CREATED)
def create_screening(screening: ScreeningCreate, db: Session = Depends(get_db), current_user: User = Depends(require_asha)):
    patient = db.query(Patient).filter(Patient.patient_id == screening.patient_id).first()
    if not patient:
        raise HTTPException(status_code=400, detail="Invalid patient_id")
        
    while True:
        sid = f"S-{uuid.uuid4().hex[:12]}"
        if not db.query(Screening).filter(Screening.screening_id == sid).first():
            break
    
    db_screening = Screening(
        screening_id=sid,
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
