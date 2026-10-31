"""
FastAPI Router for Health Screening Predictions (Week 6 — Task 2)
Exposes POST /predict endpoint wrapping the HealthScreeningPredictor pipeline.
Strips identity fields, maps probabilities/SHAP to plain language factors, and includes recommendation lookup.
"""
import logging
import math
from typing import Dict, Any, List, Optional
from fastapi import APIRouter, Depends, HTTPException
from app.core.dependencies import get_current_user
from app.models import User
from app.schemas.features import PredictRequest, ClinicalIntake
from app.ml.predictor import HealthScreeningPredictor

logger = logging.getLogger(__name__)

router = APIRouter(tags=["predict"])

# Global predictor instance initialized lazily
_predictor: Optional[HealthScreeningPredictor] = None

def get_predictor() -> HealthScreeningPredictor:
    global _predictor
    if _predictor is None:
        _predictor = HealthScreeningPredictor()
        _predictor.load_artifacts()
    return _predictor


RECOMMENDATION_LOOKUP = {
    "hypertension": {
        "High": "Urgent referral to Community Health Center (CHC) doctor for anti-hypertensive clinical evaluation, salt reduction counseling, and blood pressure monitoring.",
        "Low": "Blood pressure is within normal range. Advise routine low-sodium diet, active lifestyle, and annual health check."
    },
    "diabetes": {
        "High": "Advise urgent clinical evaluation for diabetes, fasting blood glucose testing at CHC, and dietary modifications to reduce refined carbohydrates.",
        "Medium": "Advise lifestyle and dietary modifications, increase physical activity, and schedule follow-up blood glucose testing in 30 days.",
        "Low": "Blood glucose and risk factors within low risk range. Maintain healthy diet and regular physical activity."
    },
    "cvd": {
        "High": "Immediate referral for cardiovascular triage, tobacco cessation counseling, lipid profile testing, and ECG monitoring at primary health center.",
        "Medium": "Advise cardiovascular risk management, regular blood pressure check-ups, dietary improvements, and tobacco cessation if applicable.",
        "Low": "Low 10-year cardiovascular risk. Encourage regular exercise, balanced nutrition, and routine wellness screening."
    }
}


def _format_plain_language_factor(feature_name: str, raw_val: Any, raw_intake: dict) -> str:
    """Converts raw feature names and values into plain-language clinical factor strings."""
    fn = feature_name.lower()

    if "blood_glucose" in fn or fn == "glucose":
        val = raw_intake_value(raw_intake, "blood_glucose_level", "glucose", fallback=raw_val)
        return f"Blood Glucose Level ({val} mg/dL)"
    elif "bmi" in fn:
        val = raw_intake_value(raw_intake, "bmi", "BMI", fallback=raw_val)
        return f"Body Mass Index ({val} kg/m²)"
    elif fn == "sysbp":
        val = raw_intake_value(raw_intake, "sysBP", fallback=raw_val)
        return f"Systolic Blood Pressure ({val} mmHg)"
    elif fn == "diabp":
        val = raw_intake_value(raw_intake, "diaBP", fallback=raw_val)
        return f"Diastolic Blood Pressure ({val} mmHg)"
    elif fn == "age":
        val = int(raw_intake_value(raw_intake, "age", fallback=raw_val))
        return f"Age ({val} Years)"
    elif "hypertension" in fn or "prevalenthyp" in fn:
        # Rule-derived from the BP measured at this screening, not a medical-history answer
        is_hyp = raw_intake.get("hypertension") == 1 or raw_intake.get("prevalentHyp") == 1
        return "Blood pressure at screening: high (>= 140/90)" if is_hyp else "Blood pressure at screening: normal"
    elif fn == "diabetes":
        # Model-estimated from the diabetes screening, not a diagnosis
        is_diab = raw_intake.get("diabetes") == 1
        return "Diabetes screening result: positive (model-estimated)" if is_diab else "Diabetes screening result: negative (model-estimated)"
    elif "heart_disease" in fn:
        is_hd = raw_intake.get("heart_disease") == 1
        return "Self-Reported Heart Disease" if is_hd else "No Heart Disease History"
    elif "smoking_history" in fn or "smoker" in fn or "cigs" in fn:
        hist = raw_intake.get("smoking_history", "unknown")
        cigs = raw_intake.get("cigsPerDay", 0)
        if cigs > 0:
            return f"Tobacco Smoking ({cigs} cigs/day)"
        return f"Smoking History ({hist})"
    elif "heartrate" in fn:
        val = raw_intake_value(raw_intake, "heartRate", fallback=raw_val)
        return f"Resting Heart Rate ({val} bpm)"
    elif "bpmeds" in fn:
        is_meds = raw_intake.get("BPMeds") == 1
        return "On BP Medication" if is_meds else "No BP Medication"
    elif "gender" in fn or "sex" in fn:
        gen = raw_intake.get("gender", "Male" if raw_intake.get("sex") == 1 else "Female")
        return f"Gender ({gen})"
    else:
        return f"{feature_name.replace('_', ' ').title()}"


def raw_intake_value(raw_intake: dict, primary_key: str, secondary_key: str = None, fallback: Any = None) -> Any:
    if primary_key in raw_intake and raw_intake[primary_key] is not None:
        return raw_intake[primary_key]
    if secondary_key and secondary_key in raw_intake and raw_intake[secondary_key] is not None:
        return raw_intake[secondary_key]
    return fallback


def extract_top_shap_factors(shap_explanations: List[dict], raw_intake: dict, top_k: int = 3,
                             risk_level: str = "Low") -> List[str]:
    """
    Converts the top-k SHAP contributions into plain-language strings.
    Low: largest by absolute value. Medium/High: features that pushed risk UP come first (largest first),
    then the remaining ones by absolute value to fill up to top_k.
    """
    if not shap_explanations:
        return []

    if risk_level == "Low":
        key = lambda x: -abs(x.get("shap_value", 0.0))
    else:
        key = lambda x: (x.get("shap_value", 0.0) <= 0, -abs(x.get("shap_value", 0.0)))
    ordered = sorted(shap_explanations, key=key)

    factors = []
    seen = set()
    for item in ordered:
        feat = item.get("feature", "")
        formatted = _format_plain_language_factor(feat, item.get("value"), raw_intake)
        if formatted not in seen:
            seen.add(formatted)
            factors.append(formatted)
            if len(factors) >= top_k:
                break
    return factors


def probability_label(probability: Optional[float]) -> Optional[str]:
    """Display label for a 0-100 probability: "<1%", ">99%" or e.g. "23%". None stays None."""
    if probability is None:
        return None
    if probability < 1:
        return "<1%"
    if probability > 99:
        return ">99%"
    return f"{math.floor(probability + 0.5)}%"


def build_result_cards(clinical: dict, raw_result: dict) -> Dict[str, Any]:
    """
    Turns a predictor result into the three cards (hypertension / diabetes / cvd) shared by
    POST /predict and POST /api/screenings/{id}/predict. Does not modify its inputs.
    """
    # Intake as seen by the models: supplied values plus the derived inputs (the predictor does not mutate its input)
    derived = raw_result["derived_inputs"]
    intake = {**clinical, "hypertension": derived["hypertension"],
              "prevalentHyp": derived["prevalentHyp"], "diabetes": derived["diabetes_flag_for_cvd"]}

    # Hypertension (rule-based)
    hyp_flag = raw_result.get("hypertension_rule_result", 0)
    hyp_risk_level = "High" if hyp_flag == 1 else "Low"

    hyp_factors = []
    sys_val = clinical.get("sysBP")
    dia_val = clinical.get("diaBP")
    if hyp_flag == 1:
        if sys_val and sys_val >= 140:
            hyp_factors.append(f"Elevated Systolic BP ({sys_val} mmHg ≥ 140)")
        if dia_val and dia_val >= 90:
            hyp_factors.append(f"Elevated Diastolic BP ({dia_val} mmHg ≥ 90)")
    else:
        hyp_factors.append(f"Systolic BP ({sys_val} mmHg)")
        hyp_factors.append(f"Diastolic BP ({dia_val} mmHg)")

    cards = {
        "hypertension": {
            "diseaseName": "Hypertension Risk",
            "riskLevel": hyp_risk_level,
            "probability": None,  # Rule-based deterministic: None per user confirmation
            "probabilityLabel": None,
            "method": "rule",
            "factors": hyp_factors[:3],
            "recommendation": RECOMMENDATION_LOOKUP["hypertension"][hyp_risk_level]
        }
    }

    # Diabetes and CVD (ML models)
    for key, disease_name in (("diabetes", "Diabetes Risk"), ("cvd", "Cardiovascular (CVD) Risk")):
        raw = raw_result.get(key, {})
        pct = round(raw.get("model_probability", 0.0) * 100.0, 1)
        risk = raw["risk_band"]
        cards[key] = {
            "diseaseName": disease_name,
            "riskLevel": risk,
            "probability": pct,
            "probabilityLabel": probability_label(pct),
            "method": "model",
            "factors": extract_top_shap_factors(raw.get("shap_explanations", []), intake, top_k=3, risk_level=risk),
            "recommendation": RECOMMENDATION_LOOKUP[key][risk]
        }
    return {"hypertension": cards["hypertension"], "diabetes": cards["diabetes"], "cvd": cards["cvd"]}


@router.post("/predict")
def predict_health_screening(request: PredictRequest, current_user: User = Depends(get_current_user)) -> Dict[str, Any]:
    """
    POST /predict
    Exposes the 3-stage health screening prediction pipeline.
    Patient identity fields are stripped before ML inference.
    Returns mapped risk assessments for Hypertension, Diabetes, and CVD.
    """
    try:
        predictor = get_predictor()

        # 1. Strip patient identity fields - strictly pass only clinical intake dictionary
        raw_clinical_data = request.to_raw_predictor_dict()

        # 2. Call existing predictor chain
        raw_result = predictor.predict(raw_clinical_data, generate_shap=True)

        # 3. Map to result cards
        return build_result_cards(raw_clinical_data, raw_result)

    except Exception:
        logger.exception("POST /predict failed")
        raise HTTPException(status_code=500, detail="Prediction failed. Please try again later.")
