r"""
Export the frozen v2 models + adapter rules + recommendation text to ONE deterministic JSON for the
offline JavaScript scorer (Task 8).  Output: edge/assets/edge_models.json

Run from the repo root with the backend interpreter (it has the backend packages):
    E:/semextra/ASHA/venv-backend/Scripts/python.exe ml/scripts/export_edge_assets.py
The file is byte-identical on every run (sorted keys, no whitespace, LF only).
"""
import hashlib
import json
import os
import sys

sys.dont_write_bytecode = True
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "backend"))

from app.ml.portable_models import DEFAULT_DIR  # noqa: E402
from app.routers.predict import build_result_cards  # noqa: E402
from app.services import screening_adapter as sa  # noqa: E402

OUT = os.path.join(ROOT, "edge", "assets", "edge_models.json")
EDGE_ASSET_VERSION = "1.0.0"
SOURCE_FILES = ["diabetes_xgb.json", "diabetes_meta.json", "cvd_meta.json"]
# Plausibility bounds of ClinicalIntake (backend/app/schemas/features.py validators), inclusive.
# Verified against the real schema by the golden "invalid" cases.
BOUNDS = {"age": [1, 120], "sysBP": [50, 260], "diaBP": [30, 180], "heartRate": [30, 240],
          "bmi": [10, 75], "glucose": [40, 600], "cigsPerDay": [0, 120]}


def _sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def _load(name):
    with open(os.path.join(DEFAULT_DIR, name), encoding="utf-8") as f:
        return json.load(f)


def _trees(booster_json):
    """Flatten all trees into global arrays. Leaves: feat = -1 and value = leaf value; splits: value = threshold."""
    learner = booster_json["learner"]
    assert learner["objective"]["name"] == "binary:logistic"
    model = learner["gradient_booster"]["model"]
    feat, value, left, right, dleft, roots = [], [], [], [], [], []
    for t in model["trees"]:
        assert set(t["split_type"]) == {0} and not t["categories"], "categorical splits are not supported"
        off = len(feat)
        roots.append(off)
        for i in range(len(t["left_children"])):
            is_leaf = t["left_children"][i] == -1
            feat.append(-1 if is_leaf else t["split_indices"][i])
            value.append(t["split_conditions"][i])
            left.append(-1 if is_leaf else off + t["left_children"][i])
            right.append(-1 if is_leaf else off + t["right_children"][i])
            dleft.append(int(t["default_left"][i]))
    bs = learner["learner_model_param"]["base_score"].strip("[]")
    return {"feat": feat, "value": value, "left": left, "right": right, "defaultLeft": dleft, "roots": roots,
            "baseScore": float(bs), "link": "logistic"}


def _recommendations():
    """Every disease x band text, taken from the REAL build_result_cards (not retyped)."""
    out = {"hypertension": {}, "diabetes": {}, "cvd": {}}
    base = {"derived_inputs": {"hypertension": 0, "prevalentHyp": 0, "diabetes_flag_for_cvd": 0}}
    clinical = {"sysBP": 120.0, "diaBP": 80.0}
    for flag, band in ((0, "Low"), (1, "High")):
        cards = build_result_cards(clinical, {**base, "hypertension_rule_result": flag,
                                              "diabetes": {"model_probability": 0.0, "risk_band": "Low"},
                                              "cvd": {"model_probability": 0.0, "risk_band": "Low"}})
        out["hypertension"][band] = cards["hypertension"]["recommendation"]
    for band in ("Low", "Medium", "High"):
        cards = build_result_cards(clinical, {**base, "hypertension_rule_result": 0,
                                              "diabetes": {"model_probability": 0.0, "risk_band": band},
                                              "cvd": {"model_probability": 0.0, "risk_band": band}})
        out["diabetes"][band] = cards["diabetes"]["recommendation"]
        out["cvd"][band] = cards["cvd"]["recommendation"]
    return out


def build():
    dm, cm = _load("diabetes_meta.json"), _load("cvd_meta.json")
    booster = _load("diabetes_xgb.json")
    assert dm["model_version"] == cm["model_version"]
    return {
        "version": EDGE_ASSET_VERSION,
        "modelVersion": dm["model_version"],
        "sources": {n: _sha(os.path.join(DEFAULT_DIR, n)) for n in SOURCE_FILES},
        "diabetes": {
            "featureNames": dm["feature_names"],
            "numericInputs": dm["numeric_inputs"],
            "categoricalInputs": dm["categorical_inputs"],
            "scaler": dm["scaler"],
            "trees": _trees(booster),
            "calibrator": {"type": "isotonic", "x": dm["calibrator"]["X_thresholds"],
                           "y": dm["calibrator"]["y_thresholds"]},
            "thresholds": dm["thresholds"],
        },
        "cvd": {
            "featureNames": cm["feature_names"],
            "scaler": cm["scaler"],
            "coef": cm["logistic_regression"]["coef"],
            "intercept": cm["logistic_regression"]["intercept"],
            "platt": {"slope": cm["calibrator"]["slope"], "intercept": cm["calibrator"]["intercept"],
                      "clipEpsilon": cm["calibrator"]["clip_epsilon"]},
            "thresholds": cm["thresholds"],
            "diabetesFlagThreshold": cm["cvd_input_diabetes_threshold"],
        },
        "hypertension": {"sysThreshold": 140, "diaThreshold": 90},
        "adapter": {
            "minAdultAge": sa.MIN_ADULT_AGE,
            "trainAgeRange": [[k, *v] for k, v in sa.TRAIN_AGE_RANGE.items()],  # list: order = warning order
            "defaultHeartRate": sa.DEFAULT_HEART_RATE_BPM,
            "defaultCigsPerDayCurrentSmoker": sa.DEFAULT_CIGS_PER_DAY_CURRENT_SMOKER,
            "bounds": BOUNDS,
            "genderMap": {"female": "Female", "male": "Male"},
            "genderOther": "Other",
            "smokingValues": ["never", "former", "current"],
            "smokingNoInfo": ["no_info", "no info"],
            "yesNo": {"yes": 1, "no": 0},
        },
        "recommendations": _recommendations(),
    }


def main():
    data = build()
    text = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "wb") as f:
        f.write(text.encode("ascii"))
    import gzip
    raw = len(text)
    print(f"wrote {OUT}: {raw:,} bytes raw, {len(gzip.compress(text.encode(), 9, mtime=0)):,} bytes gzip")
    if raw > 2 * 1024 * 1024:
        sys.exit("STOP: asset exceeds 2 MB")


if __name__ == "__main__":
    main()
