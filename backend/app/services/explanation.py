"""
Explanation shaping (Task 9)
============================
Turns HealthScreeningPredictor.explain_detail() into the numeric per-feature contributions the doctor
dashboard charts. Pure functions: no database, no writes. Probabilities and risk levels come from the same
code as the result cards (app.routers.predict).

Scores are in the uncalibrated model-score space (log-odds). The displayed probability is a monotonic
calibration of rawScore, so directions agree but bar lengths are log-odds, not percentage points.
"""
from app.routers.predict import build_result_cards

EXPLANATION_VERSION = "1"
SYS_THRESHOLD, DIA_THRESHOLD = 140, 90

# One-hot column prefixes merged into their original input feature (sum of SHAP: still additive)
ONE_HOT_FIELDS = ("gender", "smoking_history")

# meta.estimatedFields[].field -> model feature names it feeds
ESTIMATED_TO_FEATURES = {"bmi_computed": {"bmi", "BMI"}, "heart_rate": {"heartRate"},
                         "cigarettes_per_day": {"cigsPerDay"}}

# Bare feature names for the chart (the value goes in displayValue). Differences from the card wording are
# listed in docs/explanation_endpoint.md.
LABELS = {"age": "Age", "sex": "Sex", "gender": "Gender", "bmi": "Body Mass Index", "BMI": "Body Mass Index",
          "blood_glucose_level": "Blood Glucose Level", "glucose": "Blood Glucose Level",
          "sysBP": "Systolic BP", "diaBP": "Diastolic BP", "heartRate": "Resting Heart Rate",
          "heart_disease": "Heart disease (self-reported)", "BPMeds": "On BP medication",
          "hypertension": "Blood pressure at screening", "prevalentHyp": "Blood pressure at screening",
          "diabetes": "Diabetes screening result (model-estimated)", "currentSmoker": "Current smoker",
          "cigsPerDay": "Cigarettes per day", "smoking_history": "Smoking history"}
UNITS = {"blood_glucose_level": "mg/dL", "glucose": "mg/dL", "bmi": "kg/m²", "BMI": "kg/m²", "sysBP": "mmHg",
         "diaBP": "mmHg", "heartRate": "bpm", "age": "years"}
YES_NO = ("heart_disease", "BPMeds", "currentSmoker")


def base_feature(column: str) -> str:
    """'gender_Female' -> 'gender', 'smoking_history_never' -> 'smoking_history', others unchanged."""
    for field in ONE_HOT_FIELDS:
        if column.startswith(field + "_"):
            return field
    return column


def aggregate(shap_explanations):
    """[{feature, value, shap_value}] per model column -> {input feature: summed shap}, in first-seen order."""
    out = {}
    for item in shap_explanations:
        f = base_feature(item["feature"])
        out[f] = out.get(f, 0.0) + item["shap_value"]
    return out


def label(feature: str) -> str:
    return LABELS[feature]


def display_value(feature: str, intake: dict) -> str:
    v = intake.get(feature)
    if feature in YES_NO:
        return "yes" if v == 1 else "no"
    if feature in ("hypertension", "prevalentHyp"):
        return "high (>= 140/90)" if v == 1 else "normal"
    if feature == "diabetes":
        return "positive" if v == 1 else "negative"
    if feature == "sex":
        return "male" if v == 1 else "female"
    if feature == "smoking_history":
        return str(v).lower()
    if feature in UNITS:
        return f"{v:g} {UNITS[feature]}"
    if feature == "cigsPerDay":
        return f"{v:g}"
    return str(v)


def _estimated_features(estimated_fields):
    out = set()
    for e in estimated_fields:
        out |= ESTIMATED_TO_FEATURES.get(e["field"], set())
    return out


def shape_model(shap_explanations, base_value, raw_score, intake, estimated_fields, limit):
    """Contributions block for one model: top `limit` by |shap|, then the remainder."""
    agg = aggregate(shap_explanations)
    total = sum(abs(s) for s in agg.values())
    estimated = _estimated_features(estimated_fields)
    ordered = sorted(agg.items(), key=lambda kv: -abs(kv[1]))  # stable: ties keep model column order
    contributions = [{
        "feature": f,
        "label": label(f),
        "displayValue": display_value(f, intake),
        "shap": s,
        "direction": "increases" if s > 0 else "decreases",
        "share": abs(s) / total if total else 0.0,
        "estimated": f in estimated,
        "rank": i,
    } for i, (f, s) in enumerate(ordered[:limit], start=1)]
    rest = ordered[limit:]
    return {"scoreSpace": "log-odds", "baseValue": base_value, "rawScore": raw_score,
            "contributions": contributions,
            "remainder": {"count": len(rest), "shap": sum(s for _, s in rest)}}


def hypertension_block(card, intake):
    sys_bp, dia_bp = intake["sysBP"], intake["diaBP"]
    return {"method": "rule", "riskLevel": card["riskLevel"], "probability": None,
            "rule": {"sysBP": sys_bp, "diaBP": dia_bp, "sysThreshold": SYS_THRESHOLD, "diaThreshold": DIA_THRESHOLD,
                     "sysExceeds": sys_bp >= SYS_THRESHOLD, "diaExceeds": dia_bp >= DIA_THRESHOLD},
            "contributions": []}


def build_diseases(detail, estimated_fields, limit):
    """detail = predictor.explain_detail(intake). Returns (diseases dict, cards)."""
    intake, result = detail["intake"], detail["result"]
    cards = build_result_cards(intake, result)
    diseases = {"hypertension": hypertension_block(cards["hypertension"], intake)}
    for key in ("diabetes", "cvd"):
        card = cards[key]
        diseases[key] = {
            "riskLevel": card["riskLevel"], "probability": card["probability"],
            "probabilityLabel": card["probabilityLabel"],
            **shape_model(result[key]["shap_explanations"], detail[key]["base_value"], detail[key]["raw_score"],
                          intake, estimated_fields, limit),
        }
    # key order: hypertension, diabetes, cvd (as the cards)
    return diseases, cards


def consistent_with_stored(cards, stored):
    """stored: list of (card key, risk_level, probability), one per stored Prediction row.
    None when nothing is stored; False unless the rows are exactly one per disease (any partial or duplicated
    set); otherwise every row must match the recomputed card (riskLevel equal, probability within 0.1)."""
    if not stored:
        return None
    if sorted(k for k, _, _ in stored) != sorted(cards):
        return False
    for key, risk, prob in stored:
        card = cards[key]
        if risk != card["riskLevel"]:
            return False
        if (prob is None) != (card["probability"] is None):
            return False
        if prob is not None and abs(prob - card["probability"]) > 0.1:
            return False
    return True
