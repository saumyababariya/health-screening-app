from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models import Patient, User
from app.core.dependencies import get_current_user
import uuid
import datetime
from app.schemas.patient import PatientCreate, PatientResponse, PatientHistoryResponse

router = APIRouter(prefix="/patients", tags=["patients"])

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
