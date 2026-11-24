from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models import Prediction, Screening, User
from app.core.dependencies import get_current_user
import uuid
import datetime
from app.schemas.prediction import PredictionCreate, PredictionResponse

router = APIRouter(prefix="/predictions", tags=["predictions"])

@router.post("", response_model=PredictionResponse, status_code=status.HTTP_201_CREATED)
def create_prediction(prediction: PredictionCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    screening = db.query(Screening).filter(Screening.screening_id == prediction.screening_id).first()
    if not screening:
        raise HTTPException(status_code=404, detail="Screening not found")
        
    while True:
        pid = f"PR-{uuid.uuid4().hex[:12]}"
        if not db.query(Prediction).filter(Prediction.prediction_id == pid).first():
            break
    
    db_pred = Prediction(
        prediction_id=pid,
        screening_id=prediction.screening_id,
        disease=prediction.disease,
        risk_level=prediction.risk_level,
        probability=prediction.probability,
        contributing_factors=prediction.contributing_factors,
        model_version=prediction.model_version,
        created_at=datetime.datetime.utcnow()
    )
    
    db.add(db_pred)
    try:
        db.commit()
        db.refresh(db_pred)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=400, detail="Database constraint failure")
        
    return db_pred
