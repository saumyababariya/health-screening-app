"""
POST /api/screenings/{screening_id}/predict (Task 7)
Scores a stored screening and saves the three results as Prediction rows (replacing any earlier ones
for that screening). Access rules mirror GET /api/screenings/{id}: any authenticated, active user.
"""
import datetime
import uuid
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.database import get_db
from app.models import Prediction, Screening, User
from app.routers import predict as predict_module
from app.schemas.prediction import PredictionCreate
from app.services.screening_adapter import (
    InvalidValuesError, MissingFieldsError, NotEligibleError, screening_to_intake)

router = APIRouter(tags=["predict"])

# API card key -> her Prediction.disease value
DISEASE_NAMES = {"hypertension": "hypertension", "diabetes": "diabetes", "cvd": "cardiovascular"}


def _unprocessable(**detail):
    return HTTPException(status_code=422, detail=detail)


@router.post("/screenings/{screening_id}/predict")
def predict_for_screening(screening_id: str, db: Session = Depends(get_db),
                          current_user: User = Depends(get_current_user)) -> Dict[str, Any]:
    screening = db.query(Screening).filter(Screening.screening_id == screening_id).first()
    if not screening:
        raise HTTPException(status_code=404, detail="Screening not found")

    try:
        intake, report = screening_to_intake(screening)
    except NotEligibleError as e:
        raise _unprocessable(code="not_eligible_age", message=str(e))
    except MissingFieldsError as e:
        raise _unprocessable(code="missing_fields", fields=e.fields)
    except InvalidValuesError as e:
        raise _unprocessable(code="invalid_values", fields=e.fields, messages=e.messages)

    predictor = predict_module.get_predictor()
    try:
        raw_result = predictor.predict(intake, generate_shap=True)
    except ValueError as e:
        raise _unprocessable(code="invalid_values", fields=[], messages=[str(e)])
    cards = predict_module.build_result_cards(intake, raw_result)

    model_version = predictor.diabetes_model.meta["model_version"]
    now = datetime.datetime.now(datetime.timezone.utc)
    # Stored the way her code stores times (naive UTC). Probability stays on the card's 0-100 scale, like her
    # POST /predictions example; factors are comma-separated text like her "age, bmi" example.
    rows = []
    for key, card in cards.items():
        data = PredictionCreate(
            screening_id=screening_id, disease=DISEASE_NAMES[key], risk_level=card["riskLevel"],
            probability=card["probability"], contributing_factors=", ".join(card["factors"]),
            model_version="rule" if card["method"] == "rule" else model_version)
        rows.append(Prediction(prediction_id=f"PR-{uuid.uuid4().hex[:12]}", created_at=now.replace(tzinfo=None),
                               **data.model_dump(exclude={"screening_id"}), screening_id=screening_id))

    try:
        db.query(Prediction).filter(Prediction.screening_id == screening_id,
                                    Prediction.disease.in_(list(DISEASE_NAMES.values()))
                                    ).delete(synchronize_session=False)
        db.add_all(rows)
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail={"code": "save_failed", "message": "Could not save predictions"})

    return {
        **cards,
        "meta": {
            "screeningId": screening_id,
            "estimatedFields": report.estimated_fields,
            "assumptions": report.assumptions,
            "warnings": report.warnings,
            "reportedHistory": report.reported_history,
            "modelVersion": model_version,
            "predictedAt": now.isoformat().replace("+00:00", "Z"),
        },
    }
