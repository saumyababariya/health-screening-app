"""
Portable (pickle-free) final models (Task 5)
============================================
Loads the v2 artifacts (JSON + XGBoost native JSON). Only numpy, json, os and xgboost are imported at
module level: no scikit-learn, joblib or pickle, so the models do not depend on the scikit-learn version.

Not wired into the predictor yet (that is Task 6).
"""
import json
import os

import numpy as np
import xgboost as xgb

DEFAULT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "artifacts", "v2")


def _load_json(directory, filename):
    with open(os.path.join(directory, filename), encoding="utf-8") as f:
        return json.load(f)


def _as_dict(features):
    """Accept a dict or a one-row DataFrame (duck-typed so pandas is not imported here)."""
    if hasattr(features, "iloc"):
        return features.iloc[0].to_dict()
    return features


def _vector(features, names):
    f = _as_dict(features)
    missing = [n for n in names if n not in f]
    if missing:
        raise ValueError(f"Missing required features: {missing}")
    return np.array([float(f[n]) for n in names], dtype=np.float64)


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


class _PortableBase:
    def __init__(self, meta):
        self.meta = meta
        self.feature_names = list(meta["feature_names"])
        self.t_screen = meta["thresholds"]["t_screen"]
        self.t_high = meta["thresholds"]["t_high"]
        self._mean = np.array(meta["scaler"]["mean"], dtype=np.float64)
        self._scale = np.array(meta["scaler"]["scale"], dtype=np.float64)

    def scale(self, features):
        return (_vector(features, self.feature_names) - self._mean) / self._scale

    def band(self, prob):
        if prob < self.t_screen:
            return "Low"
        return "Medium" if prob < self.t_high else "High"

    def predict_proba_calibrated(self, features):
        return float(self.calibrate(self.predict_raw(features)))

    def _contributions(self, features, shap_values):
        scaled = self.scale(features)
        return [{"feature": n, "value": float(scaled[i]), "shap_value": float(shap_values[i])}
                for i, n in enumerate(self.feature_names)]


class PortableDiabetesModel(_PortableBase):
    def __init__(self, directory=None):
        directory = directory or DEFAULT_DIR
        super().__init__(_load_json(directory, "diabetes_meta.json"))
        self.booster = xgb.Booster()
        self.booster.load_model(os.path.join(directory, self.meta["model_file"]))
        cal = self.meta["calibrator"]
        self._x = np.array(cal["X_thresholds"], dtype=np.float64)
        self._y = np.array(cal["y_thresholds"], dtype=np.float64)
        self._explainer = None

    def predict_raw(self, features):
        """Raw (uncalibrated) positive-class probability from the XGBoost model."""
        dm = xgb.DMatrix(self.scale(features).reshape(1, -1).astype(np.float32))
        return float(self.booster.predict(dm)[0])

    def calibrate(self, raw):
        # isotonic regression with out_of_bounds="clip": linear interpolation, clamped at both ends
        return float(np.clip(np.interp(raw, self._x, self._y), 0.0, 1.0))

    def explain(self, features):
        """Tree SHAP in scaled space (log-odds), same structure as the current predictor."""
        if self._explainer is None:
            import shap  # lazy: only needed for explanations
            self._explainer = shap.TreeExplainer(self.booster)
        vals = np.asarray(self._explainer.shap_values(self.scale(features).reshape(1, -1)))
        return self._contributions(features, vals.reshape(-1, len(self.feature_names))[0])


class PortableCVDModel(_PortableBase):
    def __init__(self, directory=None):
        directory = directory or DEFAULT_DIR
        super().__init__(_load_json(directory, "cvd_meta.json"))
        lr = self.meta["logistic_regression"]
        self._coef = np.array(lr["coef"], dtype=np.float64)
        self._intercept = float(lr["intercept"])
        self._platt = self.meta["calibrator"]
        self.diabetes_flag_threshold = self.meta["cvd_input_diabetes_threshold"]

    def predict_raw(self, features):
        return float(_sigmoid(self.scale(features) @ self._coef + self._intercept))

    def calibrate(self, raw):
        eps = self._platt["clip_epsilon"]
        p = min(max(raw, eps), 1 - eps)
        return float(_sigmoid(self._platt["slope"] * np.log(p / (1 - p)) + self._platt["intercept"]))

    def explain(self, features):
        """Exact linear SHAP: coef * scaled value (log-odds)."""
        return self._contributions(features, self._coef * self.scale(features))

    def diabetes_flag(self, diabetes_probability):
        """Binary diabetes input for the CVD model, from the calibrated diabetes probability."""
        return 1 if diabetes_probability >= self.diabetes_flag_threshold else 0


def encode_diabetes_input(raw, directory=None):
    """Raw diabetes inputs -> the 14 unscaled encoded columns, in the stored feature order."""
    meta = _load_json(directory or DEFAULT_DIR, "diabetes_meta.json")
    out = {}
    for col in meta["numeric_inputs"]:
        if col not in raw:
            raise ValueError(f"Missing required diabetes feature: {col}")
        out[col] = float(raw[col])
    for field, levels in meta["categorical_inputs"].items():
        if field not in raw:
            raise ValueError(f"Missing required diabetes feature: {field}")
        if raw[field] not in levels:
            raise ValueError(f"Unknown {field} category {raw[field]!r}; expected one of {levels}")
        for lv in levels:
            out[f"{field}_{lv}"] = 1.0 if raw[field] == lv else 0.0
    return {name: out[name] for name in meta["feature_names"]}
