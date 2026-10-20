"""
GET /api/screenings/{screening_id}/explanation (Task 9)
Recomputes per-feature SHAP contributions for a stored screening, on demand. Read-only: no writes.
Auth, access rule and error shapes mirror POST /api/screenings/{id}/predict.
"""
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.database import get_db
from app.models import Prediction, Screening, User
from app.routers import predict as predict_module
from app.routers.screening_predict import DISEASE_NAMES, _unprocessable
from app.services import explanation
from app.services.screening_adapter import (
    InvalidValuesError, MissingFieldsError, NotEligibleError, screening_to_intake)

router = APIRouter(tags=["predict"])


@router.get("/screenings/{screening_id}/explanation")
def explain_screening(screening_id: str, limit: int = Query(10, ge=1, le=30), db: Session = Depends(get_db),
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
        detail = predictor.explain_detail(intake)
    except ValueError as e:
        raise _unprocessable(code="invalid_values", fields=[], messages=[str(e)])
    diseases, cards = explanation.build_diseases(detail, report.estimated_fields, limit)

    key_by_disease = {v: k for k, v in DISEASE_NAMES.items()}
    stored = [(key_by_disease[p.disease], p.risk_level, p.probability)
              for p in db.query(Prediction).filter(Prediction.screening_id == screening_id,
                                                   Prediction.disease.in_(list(key_by_disease))).all()]

    return {
        "screeningId": screening_id,
        "diseases": diseases,
        "consistentWithStored": explanation.consistent_with_stored(cards, stored),
        "meta": {
            "estimatedFields": report.estimated_fields,
            "assumptions": report.assumptions,
            "warnings": report.warnings,
            "reportedHistory": report.reported_history,
            "modelVersion": predictor.diabetes_model.meta["model_version"],
            "explanationVersion": explanation.EXPLANATION_VERSION,
        },
    }
