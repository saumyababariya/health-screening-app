"""
ML Predictor Module (Week 6 - Task 6)
Three-stage screening chain on the portable, pickle-free v2 models (see portable_models.py).
No joblib, pandas or scikit-learn is used here, so the result does not depend on the installed
scikit-learn version.
"""
import os

from .portable_models import (
    DEFAULT_DIR,
    PortableCVDModel,
    PortableDiabetesModel,
    encode_diabetes_input,
)
from .rules import calculate_hypertension

# Raw inputs the caller must supply. hypertension / prevalentHyp / diabetes are derived here.
DIABETES_REQUIRED = ["gender", "age", "heart_disease", "smoking_history", "bmi", "blood_glucose_level"]
CVD_REQUIRED = ["age", "sex", "currentSmoker", "cigsPerDay", "BPMeds", "sysBP", "diaBP", "BMI",
                "heartRate", "glucose"]


def _require(data: dict, names, label: str):
    for f in names:
        if data.get(f) is None:
            raise ValueError(f"Missing required {label} feature: {f}")


class HealthScreeningPredictor:
    def __init__(self, artifacts_dir: str = None):
        self.artifacts_dir = artifacts_dir or DEFAULT_DIR
        self.diabetes_model = None
        self.cvd_model = None
        self.diabetes_explainer = None
        self.cvd_explainer = None

    def load_artifacts(self):
        if not os.path.isdir(self.artifacts_dir):
            raise FileNotFoundError(f"Model artifacts folder not found at {self.artifacts_dir}")
        self.diabetes_model = PortableDiabetesModel(self.artifacts_dir)
        self.cvd_model = PortableCVDModel(self.artifacts_dir)

        # Build the SHAP TreeExplainer once, now (the model builds it lazily on first explain()).
        zero = {n: float(m) for n, m in zip(self.diabetes_model.feature_names, self.diabetes_model.meta["scaler"]["mean"])}
        self.diabetes_model.explain(zero)
        self.diabetes_explainer = self.diabetes_model._explainer
        # CVD SHAP is exact linear (coef * scaled value): nothing to build.
        self.cvd_explainer = self.cvd_model.explain

    def predict(self, raw_data: dict, generate_shap: bool = False):
        """
        Three-stage prediction chain:
        1. Hypertension rule (overrides any supplied hypertension value)
        2. Diabetes model -> calibrated probability -> band
        3. CVD model (diabetes input = 1 if calibrated diabetes probability >= stored threshold)
        The caller's dict is never modified; keys that are not model inputs (e.g. identity) are ignored.
        """
        if self.diabetes_model is None or self.cvd_model is None:
            self.load_artifacts()

        data = dict(raw_data)
        _require(data, ["sysBP", "diaBP"], "blood pressure")
        _require(data, DIABETES_REQUIRED, "diabetes")
        _require(data, CVD_REQUIRED, "CVD")

        # 1. Hypertension rule
        hyp = calculate_hypertension(data["sysBP"], data["diaBP"])
        data["hypertension"] = hyp
        data["prevalentHyp"] = hyp

        # 2. Diabetes
        dm, cm = self.diabetes_model, self.cvd_model
        diab_feats = encode_diabetes_input(data, self.artifacts_dir)
        diab_prob = dm.predict_proba_calibrated(diab_feats)

        # 3. CVD
        diab_flag = cm.diabetes_flag(diab_prob)
        data["diabetes"] = diab_flag
        cvd_feats = {n: float(data[n]) for n in cm.feature_names}
        cvd_prob = cm.predict_proba_calibrated(cvd_feats)

        def block(model, prob):
            cls = 1 if prob >= model.t_screen else 0
            return {"predicted_class": cls, "model_probability": prob, "is_positive": cls == 1,
                    "risk_band": model.band(prob)}

        result = {
            "hypertension_rule_result": hyp,
            "diabetes": block(dm, diab_prob),
            "cvd": block(cm, cvd_prob),
            "derived_inputs": {"hypertension": hyp, "prevalentHyp": hyp, "diabetes_flag_for_cvd": diab_flag},
        }
        if generate_shap:
            result["diabetes"]["shap_explanations"] = dm.explain(diab_feats)
            result["cvd"]["shap_explanations"] = cm.explain(cvd_feats)
        return result
