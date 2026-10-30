"""
POST /api/screenings/{screening_id}/predict (Task 7)
Scores a stored screening and saves the three results as Prediction rows (replacing any earlier ones
for that screening). Access rules mirror GET /api/screenings/{id}: any authenticated, active user.
"""
import datetime
import uuid
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, require_supervisor
from app.db.database import get_db
from app.ml.portable_models import encode_diabetes_input
from app.ml.rules import calculate_hypertension
from app.models import Prediction, Screening, User
from app.routers import predict as predict_module
from app.schemas.explanation import (
    DiseaseExplanation,
    FeatureContribution,
    HypertensionRuleDetails,
    ScreeningExplanationResponse,
)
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


FEATURE_LABELS = {
    "age": "Age",
    "hypertension": "Hypertension (Screening BP)",
    "prevalentHyp": "Hypertension (Screening BP)",
    "heart_disease": "History of Heart Disease",
    "bmi": "Body Mass Index",
    "BMI": "Body Mass Index",
    "blood_glucose_level": "Blood Glucose Level",
    "glucose": "Blood Glucose Level",
    "sysBP": "Systolic Blood Pressure",
    "diaBP": "Diastolic Blood Pressure",
    "heartRate": "Resting Heart Rate",
    "cigsPerDay": "Cigarettes Per Day",
    "currentSmoker": "Current Smoker",
    "BPMeds": "Blood Pressure Medication",
    "diabetes": "Estimated Diabetes Risk",
    "sex": "Sex",
    "gender": "Gender",
    "gender_Female": "Gender (Female)",
    "gender_Male": "Gender (Male)",
    "gender_Other": "Gender (Other)",
    "smoking_history_No Info": "Smoking History (No Info)",
    "smoking_history_current": "Smoking History (Current)",
    "smoking_history_ever": "Smoking History (Ever)",
    "smoking_history_former": "Smoking History (Former)",
    "smoking_history_never": "Smoking History (Never)",
    "smoking_history_not current": "Smoking History (Not Current)",
}


def _get_observed_value(feature_name: str, intake: dict, diab_feats: dict = None) -> Any:
    fn = feature_name
    if fn in ("age",):
        return intake.get("age")
    elif fn in ("bmi", "BMI"):
        return intake.get("bmi") or intake.get("BMI")
    elif fn in ("blood_glucose_level", "glucose"):
        return intake.get("blood_glucose_level") or intake.get("glucose")
    elif fn == "sysBP":
        return intake.get("sysBP")
    elif fn == "diaBP":
        return intake.get("diaBP")
    elif fn == "heartRate":
        return intake.get("heartRate")
    elif fn == "cigsPerDay":
        return intake.get("cigsPerDay")
    elif fn == "currentSmoker":
        val = intake.get("currentSmoker")
        return "Yes" if val == 1 else "No"
    elif fn == "BPMeds":
        val = intake.get("BPMeds")
        return "Yes" if val == 1 else "No"
    elif fn in ("hypertension", "prevalentHyp"):
        val = intake.get("hypertension") or intake.get("prevalentHyp")
        return "High (>= 140/90)" if val == 1 else "Normal (< 140/90)"
    elif fn == "diabetes":
        val = intake.get("diabetes")
        return "Positive (estimated)" if val == 1 else "Negative (estimated)"
    elif fn == "heart_disease":
        val = intake.get("heart_disease")
        return "Yes" if val == 1 else "No"
    elif fn == "sex":
        return "Male" if intake.get("sex") == 1 else "Female"
    elif diab_feats and fn in diab_feats:
        return 1.0 if diab_feats[fn] == 1.0 else 0.0
    return None


def _build_feature_contributions(raw_shap: list, intake: dict, limit: int, diab_feats: dict = None) -> list:
    contributions = []
    for item in raw_shap:
        fn = item.get("feature", "")
        label = FEATURE_LABELS.get(fn, fn.replace("_", " ").title())
        scaled = round(float(item.get("value", 0.0)), 4)
        shap_val = round(float(item.get("shap_value", 0.0)), 6)
        observed = _get_observed_value(fn, intake, diab_feats)

        if shap_val > 0:
            direction = "increases_risk"
            desc = f"{label} pushes model risk score upward (+{abs(shap_val):.4f})"
        elif shap_val < 0:
            direction = "decreases_risk"
            desc = f"{label} pushes model risk score downward (-{abs(shap_val):.4f})"
        else:
            direction = "neutral"
            desc = f"{label} has neutral effect on model risk score (0.0000)"

        contributions.append(
            FeatureContribution(
                feature=fn,
                label=label,
                observed_value=observed,
                scaled_value=scaled,
                shap_value=shap_val,
                direction=direction,
                description=desc,
            )
        )

    # Order strictly by absolute SHAP magnitude descending, preserving original signed values
    contributions.sort(key=lambda c: abs(c.shap_value), reverse=True)
    return contributions[:limit]


@router.get("/screenings/{screening_id}/explanation", response_model=ScreeningExplanationResponse)
def get_screening_explanation(
    screening_id: str,
    limit: int = Query(default=10, ge=1, le=50, description="Maximum number of feature contributions to return per disease"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_supervisor),
):
    screening = db.query(Screening).filter(Screening.screening_id == screening_id).first()
    if not screening:
        raise HTTPException(status_code=404, detail="Screening not found")

    predictions = db.query(Prediction).filter(Prediction.screening_id == screening_id).all()
    pred_map = {p.disease: p for p in predictions}

    # 1. Evaluate Hypertension Explanation (Deterministic Clinical Rule)
    hyp_pred = pred_map.get("hypertension")
    sys_bp = screening.systolic_bp
    dia_bp = screening.diastolic_bp

    if sys_bp is None or dia_bp is None:
        hyp_explanation = DiseaseExplanation(
            disease="hypertension",
            risk_level=hyp_pred.risk_level if hyp_pred else None,
            method="rule",
            status="unavailable",
            unavailable_reason="Blood pressure measurements are missing or incomplete on this screening record.",
        )
    else:
        sys_met = sys_bp >= 140.0
        dia_met = dia_bp >= 90.0
        thresh_met = sys_met or dia_met
        rule_details = HypertensionRuleDetails(
            systolic_bp=sys_bp,
            diastolic_bp=dia_bp,
            systolic_threshold=140.0,
            diastolic_threshold=90.0,
            systolic_threshold_met=sys_met,
            diastolic_threshold_met=dia_met,
            threshold_met=thresh_met,
        )

        factors = []
        if sys_met:
            factors.append(f"Systolic blood pressure ({sys_bp} mmHg) meets or exceeds the 140 mmHg threshold")
        if dia_met:
            factors.append(f"Diastolic blood pressure ({dia_bp} mmHg) meets or exceeds the 90 mmHg threshold")
        if not thresh_met:
            factors.append(f"Recorded blood pressure ({sys_bp}/{dia_bp} mmHg) is below the 140/90 mmHg clinical threshold")

        hyp_explanation = DiseaseExplanation(
            disease="hypertension",
            risk_level=hyp_pred.risk_level if hyp_pred else ("High" if thresh_met else "Low"),
            probability=None,
            method="rule",
            model_version="rule",
            status="available" if hyp_pred else "unavailable",
            unavailable_reason=None if hyp_pred else "Prediction record not found for hypertension. Run screening prediction first.",
            rule_details=rule_details,
            summary_factors=factors,
            message="Hypertension risk is evaluated deterministically using clinical blood pressure thresholds (systolic >= 140 mmHg or diastolic >= 90 mmHg). No SHAP values apply.",
        )

    # 2. Evaluate Diabetes and Cardiovascular Explanations (ML Models + SHAP)
    diab_pred = pred_map.get("diabetes")
    cvd_pred = pred_map.get("cardiovascular")

    # Check for pediatric case
    is_pediatric = screening.age is not None and screening.age < 18

    # Try building intake
    intake = None
    report = None
    adapter_error = None
    if not is_pediatric:
        try:
            intake, report = screening_to_intake(screening)
            hyp_val = calculate_hypertension(intake["sysBP"], intake["diaBP"])
            intake["hypertension"] = hyp_val
            intake["prevalentHyp"] = hyp_val
        except NotEligibleError as e:
            adapter_error = f"Not eligible: {e}"
        except MissingFieldsError as e:
            adapter_error = f"Missing required fields: {', '.join(e.fields)}"
        except InvalidValuesError as e:
            adapter_error = f"Invalid values: {'; '.join(e.messages)}"

    predictor = predict_module.get_predictor()

    # Diabetes
    if is_pediatric:
        diab_explanation = DiseaseExplanation(
            disease="diabetes",
            risk_level=diab_pred.risk_level if diab_pred else None,
            method="ml_model",
            status="unavailable",
            unavailable_reason="Pediatric screening: models are trained and calibrated for adults (age >= 18) only.",
        )
    elif not diab_pred:
        diab_explanation = DiseaseExplanation(
            disease="diabetes",
            risk_level=None,
            method="ml_model",
            status="unavailable",
            unavailable_reason="Prediction record not found for diabetes. Run screening prediction first.",
        )
    elif adapter_error or not intake:
        diab_explanation = DiseaseExplanation(
            disease="diabetes",
            risk_level=diab_pred.risk_level,
            probability=diab_pred.probability,
            method="ml_model",
            model_version=diab_pred.model_version,
            status="unavailable",
            unavailable_reason=adapter_error or "Unable to map screening data to model intake.",
        )
    else:
        try:
            diab_feats = encode_diabetes_input(intake, predictor.artifacts_dir)
            raw_diab_shap = predictor.diabetes_model.explain(diab_feats)
            diab_contribs = _build_feature_contributions(raw_diab_shap, intake, limit, diab_feats)
            diab_summary = predict_module.extract_top_shap_factors(
                raw_diab_shap, intake, top_k=min(3, limit), risk_level=diab_pred.risk_level or "Low"
            )
            diab_explanation = DiseaseExplanation(
                disease="diabetes",
                risk_level=diab_pred.risk_level,
                probability=diab_pred.probability,
                method="ml_model",
                model_version=diab_pred.model_version or predictor.diabetes_model.meta.get("model_version"),
                status="available",
                contributions=diab_contribs,
                summary_factors=diab_summary,
                message="Feature contributions computed using Tree SHAP in model log-odds space.",
            )
        except Exception:
            diab_explanation = DiseaseExplanation(
                disease="diabetes",
                risk_level=diab_pred.risk_level,
                probability=diab_pred.probability,
                method="ml_model",
                status="unavailable",
                unavailable_reason="Unexpected error calculating diabetes SHAP explanations.",
            )

    # Cardiovascular
    if is_pediatric:
        cvd_explanation = DiseaseExplanation(
            disease="cardiovascular",
            risk_level=cvd_pred.risk_level if cvd_pred else None,
            method="ml_model",
            status="unavailable",
            unavailable_reason="Pediatric screening: models are trained and calibrated for adults (age >= 18) only.",
        )
    elif not cvd_pred:
        cvd_explanation = DiseaseExplanation(
            disease="cardiovascular",
            risk_level=None,
            method="ml_model",
            status="unavailable",
            unavailable_reason="Prediction record not found for cardiovascular. Run screening prediction first.",
        )
    elif adapter_error or not intake:
        cvd_explanation = DiseaseExplanation(
            disease="cardiovascular",
            risk_level=cvd_pred.risk_level,
            probability=cvd_pred.probability,
            method="ml_model",
            model_version=cvd_pred.model_version,
            status="unavailable",
            unavailable_reason=adapter_error or "Unable to map screening data to model intake.",
        )
    else:
        try:
            diab_feats = encode_diabetes_input(intake, predictor.artifacts_dir)
            diab_prob = predictor.diabetes_model.predict_proba_calibrated(diab_feats)
            diab_flag = predictor.cvd_model.diabetes_flag(diab_prob)
            cvd_intake = dict(intake)
            cvd_intake["diabetes"] = diab_flag
            cvd_feats = {n: float(cvd_intake[n]) for n in predictor.cvd_model.feature_names}
            raw_cvd_shap = predictor.cvd_model.explain(cvd_feats)
            cvd_contribs = _build_feature_contributions(raw_cvd_shap, cvd_intake, limit)
            cvd_summary = predict_module.extract_top_shap_factors(
                raw_cvd_shap, cvd_intake, top_k=min(3, limit), risk_level=cvd_pred.risk_level or "Low"
            )
            cvd_explanation = DiseaseExplanation(
                disease="cardiovascular",
                risk_level=cvd_pred.risk_level,
                probability=cvd_pred.probability,
                method="ml_model",
                model_version=cvd_pred.model_version or predictor.cvd_model.meta.get("model_version"),
                status="available",
                contributions=cvd_contribs,
                summary_factors=cvd_summary,
                message="Feature contributions computed using linear SHAP (coefficients * scaled inputs).",
            )
        except Exception:
            cvd_explanation = DiseaseExplanation(
                disease="cardiovascular",
                risk_level=cvd_pred.risk_level,
                probability=cvd_pred.probability,
                method="ml_model",
                status="unavailable",
                unavailable_reason="Unexpected error calculating cardiovascular SHAP explanations.",
            )

    # 3. Overall explanation status
    statuses = [hyp_explanation.status, diab_explanation.status, cvd_explanation.status]
    if all(s == "available" for s in statuses):
        overall_status = "available"
    elif any(s == "available" for s in statuses):
        overall_status = "partially_available"
    else:
        overall_status = "unavailable"

    return ScreeningExplanationResponse(
        screening_id=screening_id,
        patient_id=screening.patient_id,
        explanation_status=overall_status,
        hypertension=hyp_explanation,
        diabetes=diab_explanation,
        cardiovascular=cvd_explanation,
        estimated_fields=report.estimated_fields if report else [],
        reported_history=report.reported_history if report else {},
    )
