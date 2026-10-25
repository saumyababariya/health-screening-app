"""
Package the FROZEN final models as portable, pickle-free artifacts (Task 5)
===========================================================================
Reads ml/scripts/results/final_models/*.pkl (loaded only, never refitted) and writes
backend/app/ml/artifacts/v2/:
  diabetes_xgb.json        XGBoost model, native JSON format
  diabetes_meta.json       scaler, calibrator, thresholds, feature order, ...
  cvd_meta.json            scaler, logistic regression, Platt calibrator, thresholds, ...
  golden_vectors.json      30 training rows per dataset with expected probability and band

The old artifacts in backend/app/ml/artifacts/ are not touched. Training rows only; no test data.
Run from the repo root:
    python ml/scripts/package_artifacts_v2.py
"""

import datetime
import hashlib
import json
import os

import joblib
import numpy as np
import sklearn
import xgboost

MODELS_DIR = os.path.join("ml", "scripts", "results", "final_models")
SPLITS_DIR = os.path.join("ml", "data", "splits")
OUT_DIR = os.path.join("backend", "app", "ml", "artifacts", "v2")
MODEL_VERSION = "2.0.0"
PLATT_EPS = 1e-6
INTENDED_USE = ("Screening and decision support only. Predictions are risk estimates, not a diagnosis. "
                "Not validated on Indian field data.")
BAND_DEFINITION = "Low < t_screen <= Medium < t_high <= High (on the calibrated probability)"


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def calibrate(meta, cal, raw):
    if meta["calibrator_kind"] == "isotonic":
        return np.clip(cal.predict(raw), 0, 1)
    p = np.clip(raw, PLATT_EPS, 1 - PLATT_EPS)
    return cal.predict_proba(np.log(p / (1 - p)).reshape(-1, 1))[:, 1]


def band(p, ts, th):
    return "Low" if p < ts else ("Medium" if p < th else "High")


def golden(name, base, cal, meta):
    split = joblib.load(os.path.join(SPLITS_DIR, f"{name}_split.pkl"))
    X, y = split["X_train"][meta["feature_names"]], np.asarray(split["y_train"]).astype(int)
    idx = list(np.where(y == 1)[0][:15]) + list(np.where(y == 0)[0][:15])
    raw = base["model"].predict_proba(X.iloc[idx])[:, 1]
    p = calibrate(meta, cal["model"], raw)
    return [{"features": {c: float(X.iloc[i][c]) for c in meta["feature_names"]},
             "expected_probability": float(pp), "expected_band": band(pp, meta["t_screen"], meta["t_high"])}
            for i, pp in zip(idx, p)]


def common_meta(name, base, meta, sources):
    return {
        "model_version": MODEL_VERSION,
        "created": datetime.datetime.now().isoformat(timespec="seconds"),
        "dataset": name, "target": meta["target"],
        "intended_use": INTENDED_USE,
        "feature_names": list(meta["feature_names"]),
        "thresholds": {"t_screen": meta["t_screen"], "t_high": meta["t_high"]},
        "band_definition": BAND_DEFINITION,
        "scaler": {"mean": [float(v) for v in base["model"].named_steps["scaler"].mean_],
                   "scale": [float(v) for v in base["model"].named_steps["scaler"].scale_]},
        "versions_at_packaging": {"numpy": np.__version__, "xgboost": xgboost.__version__, "scikit-learn": sklearn.__version__},
        "source_sha256": {os.path.basename(p): sha256(p) for p in sources},
    }


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    srcs, objs = {}, {}
    for n in ("diabetes", "cvd"):
        bp, cp = (os.path.join(MODELS_DIR, f"{n}_{k}.pkl") for k in ("base_pipeline", "calibrator"))
        for p in (bp, cp):
            if not os.path.exists(p):
                raise FileNotFoundError(p)
        srcs[n] = [bp, cp]
        objs[n] = (joblib.load(bp), joblib.load(cp))

    # ---- diabetes: XGBoost JSON + isotonic calibrator
    base, cal = objs["diabetes"]
    meta = base["metadata"]
    xgb_model = base["model"].named_steps["model"]
    xgb_model.get_booster().save_model(os.path.join(OUT_DIR, "diabetes_xgb.json"))
    iso = cal["model"]
    assert iso.out_of_bounds == "clip" and iso.increasing_
    cols = list(meta["feature_names"])
    d = common_meta("diabetes", base, meta, srcs["diabetes"])
    d.update({
        "model_file": "diabetes_xgb.json",
        "numeric_inputs": ["age", "hypertension", "heart_disease", "bmi", "blood_glucose_level"],
        "categorical_inputs": {
            "gender": [c[len("gender_"):] for c in cols if c.startswith("gender_")],
            "smoking_history": [c[len("smoking_history_"):] for c in cols if c.startswith("smoking_history_")]},
        "calibrator": {"type": "isotonic", "input": "raw positive-class probability from the XGBoost model",
                       "out_of_bounds": "clip", "method": "piecewise-linear interpolation (numpy.interp)",
                       "X_thresholds": [float(v) for v in iso.X_thresholds_], "y_thresholds": [float(v) for v in iso.y_thresholds_]},
        "shap": "Tree SHAP (shap.TreeExplainer) on the XGBoost model in scaled feature space; values in log-odds.",
    })
    with open(os.path.join(OUT_DIR, "diabetes_meta.json"), "w") as f:
        json.dump(d, f, indent=2)

    # ---- CVD: logistic regression + Platt calibrator
    base, cal = objs["cvd"]
    meta = base["metadata"]
    lr, platt = base["model"].named_steps["model"], cal["model"]
    assert list(lr.classes_) == [0, 1] and lr.coef_.shape[0] == 1
    c = common_meta("cvd", base, meta, srcs["cvd"])
    c.update({
        "logistic_regression": {"coef": [float(v) for v in lr.coef_[0]], "intercept": float(lr.intercept_[0])},
        "calibrator": {"type": "platt", "input": "logit(clip(raw probability, eps, 1 - eps))", "clip_epsilon": PLATT_EPS,
                       "slope": float(platt.coef_[0][0]), "intercept": float(platt.intercept_[0])},
        "cvd_input_diabetes_threshold": objs["diabetes"][0]["metadata"]["t_high"],
        "cvd_input_diabetes_rule": "diabetes_flag_for_cvd = 1 if calibrated diabetes probability >= cvd_input_diabetes_threshold else 0",
        "shap": ("Exact linear SHAP: coef * scaled value (log-odds). Equals shap.LinearExplainer with a zero background "
                 "because the scaled training features have mean 0."),
    })
    with open(os.path.join(OUT_DIR, "cvd_meta.json"), "w") as f:
        json.dump(c, f, indent=2)

    with open(os.path.join(OUT_DIR, "golden_vectors.json"), "w") as f:
        json.dump({n: golden(n, *objs[n], objs[n][0]["metadata"]) for n in ("diabetes", "cvd")}, f, indent=2)

    print(f"Wrote portable artifacts to {OUT_DIR}")
    for fn in sorted(os.listdir(OUT_DIR)):
        print(f"  {fn}: {os.path.getsize(os.path.join(OUT_DIR, fn))} bytes")


if __name__ == "__main__":
    main()
