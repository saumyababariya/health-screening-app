"""
Task 9 unit tests: explanation shaping and additivity. Made-up demo profiles + seeded training-split rows.
Diabetes rawScore is XGBoost's float32 margin, so base + sum(shap) matches it only to ~1e-5 (tolerance 2e-5);
CVD is exact linear (tolerance 1e-5).
"""
import hashlib
import json
import math
import os

import numpy as np
import pytest
import xgboost as xgb

from app.ml.portable_models import PortableCVDModel, PortableDiabetesModel
from app.ml.predictor import HealthScreeningPredictor
from app.routers.predict import build_result_cards
from app.schemas.features import ClinicalIntake
from app.services import explanation as ex

ROOT = os.path.join(os.path.dirname(__file__), "..", "..", "ml")
TOL = {"diabetes": 2e-5, "cvd": 1e-5}
# sha256 of json.dumps(predict(i, generate_shap=True) for the 8 demo scenarios, sort_keys=True), computed with
# predictor.py as of HEAD before Task 9 (no explain_detail, no numpy/xgboost imports)
PREDICT_GOLDEN_SHA256 = "8298e6e57d41791eecbd95d27ae2aa86a52e0f1f48fa2880aba2f4fe2e868a3f"


def _scenarios():
    with open(os.path.join(ROOT, "scripts", "results", "demo_scenarios.json"), encoding="utf-8") as f:
        out = []
        for s in json.load(f)["scenarios"]:
            i = s["inputs"]
            i = {**i, "sex": 1 if i["gender"] == "Male" else 0, "currentSmoker": i.get("currentSmoker", 0),
                 "cigsPerDay": i.get("cigsPerDay", 0.0)}
            out.append((s["scenario"], ClinicalIntake(**i).to_raw_dict()))
        return out


SCENARIOS = _scenarios()


@pytest.fixture(scope="module")
def predictor():
    p = HealthScreeningPredictor()
    p.load_artifacts()
    return p


def _sum_all(block):
    return block["baseValue"] + sum(c["shap"] for c in block["contributions"]) + block["remainder"]["shap"]


@pytest.mark.parametrize("name,intake", SCENARIOS, ids=[s[0] for s in SCENARIOS])
def test_additivity_demo_scenarios(predictor, name, intake):
    d = predictor.explain_detail(intake)
    diseases, _ = ex.build_diseases(d, [], 30)
    for k in ("diabetes", "cvd"):
        assert abs(_sum_all(diseases[k]) - diseases[k]["rawScore"]) < TOL[k]
        raw_sum = d[k]["base_value"] + sum(x["shap_value"] for x in d["result"][k]["shap_explanations"])
        assert abs(raw_sum - d[k]["raw_score"]) < TOL[k]


def _train_rows(name, n=50, seed=20261020):
    joblib = pytest.importorskip("joblib")
    path = os.path.join(ROOT, "data", "splits", f"{name}_split.pkl")
    if not os.path.exists(path):
        pytest.skip("training split not available")
    X = joblib.load(path)["X_train"]
    return X.iloc[np.random.default_rng(seed).choice(len(X), n, replace=False)].to_dict("records")


def test_additivity_diabetes_random_training_patients():
    dm = PortableDiabetesModel()
    dm.explain({n: 0.0 for n in dm.feature_names})
    base = float(np.ravel(dm._explainer.expected_value)[0])
    worst = 0.0
    for row in _train_rows("diabetes"):
        margin = float(dm.booster.predict(xgb.DMatrix(dm.scale(row).reshape(1, -1).astype(np.float32)),
                                          output_margin=True)[0])
        block = ex.shape_model(dm.explain(row), base, margin, row, [], 30)
        worst = max(worst, abs(_sum_all(block) - block["rawScore"]))
    assert worst < TOL["diabetes"]


def test_additivity_cvd_random_training_patients():
    cm = PortableCVDModel()
    worst = 0.0
    for row in _train_rows("cvd"):
        raw = cm.predict_raw(row)
        margin = float(cm.scale(row) @ cm._coef + cm._intercept)
        assert abs(margin - math.log(raw / (1 - raw))) < 1e-9  # rawScore is the logit of the raw LR probability
        block = ex.shape_model(cm.explain(row), cm._intercept, margin, row, [], 30)
        worst = max(worst, abs(_sum_all(block) - block["rawScore"]))
    assert worst < TOL["cvd"]


def test_one_hot_aggregation_is_sum_of_columns():
    shap = [{"feature": "gender_Female", "value": 0, "shap_value": 0.25},
            {"feature": "gender_Male", "value": 0, "shap_value": -0.125},
            {"feature": "smoking_history_never", "value": 0, "shap_value": 0.5},
            {"feature": "smoking_history_No Info", "value": 0, "shap_value": 0.0625},
            {"feature": "age", "value": 0, "shap_value": 1.0}]
    assert ex.aggregate(shap) == {"gender": 0.125, "smoking_history": 0.5625, "age": 1.0}
    assert ex.base_feature("smoking_history_not current") == "smoking_history"
    assert ex.base_feature("cigsPerDay") == "cigsPerDay"


def test_real_diabetes_block_has_input_features_only(predictor):
    d = predictor.explain_detail(SCENARIOS[5][1])
    feats = [c["feature"] for c in ex.build_diseases(d, [], 30)[0]["diabetes"]["contributions"]]
    assert sorted(feats) == sorted(["age", "hypertension", "heart_disease", "bmi", "blood_glucose_level",
                                    "gender", "smoking_history"])


def test_sorting_share_limit_remainder(predictor):
    d = predictor.explain_detail(SCENARIOS[5][1])  # scenario 6
    full, _ = ex.build_diseases(d, [], 30)
    top3, _ = ex.build_diseases(d, [], 3)
    for k in ("diabetes", "cvd"):
        cs = full[k]["contributions"]
        assert [c["rank"] for c in cs] == list(range(1, len(cs) + 1))
        mags = [abs(c["shap"]) for c in cs]
        assert mags == sorted(mags, reverse=True)
        assert abs(sum(c["share"] for c in cs) - 1.0) < 1e-9
        assert full[k]["remainder"] == {"count": 0, "shap": 0.0}
        assert all(c["direction"] == ("increases" if c["shap"] > 0 else "decreases") for c in cs)
        t = top3[k]
        assert t["contributions"] == cs[:3] and t["remainder"]["count"] == len(cs) - 3
        assert abs(t["remainder"]["shap"] - sum(c["shap"] for c in cs[3:])) < 1e-12
        assert abs(_sum_all(t) - _sum_all(full[k])) < 1e-12
        assert t["scoreSpace"] == "log-odds"


def test_zero_shap_share_is_zero():
    block = ex.shape_model([{"feature": "age", "value": 0, "shap_value": 0.0}], 0.0, 0.0, {"age": 40}, [], 5)
    assert block["contributions"][0]["share"] == 0.0 and block["contributions"][0]["direction"] == "decreases"


def test_estimated_flags():
    est = [{"field": "bmi_computed"}, {"field": "heart_rate"}, {"field": "cigarettes_per_day"}]
    shap = [{"feature": n, "value": 0, "shap_value": 1.0} for n in ("BMI", "heartRate", "cigsPerDay", "age")]
    intake = {"BMI": 28.1, "heartRate": 75.0, "cigsPerDay": 20.0, "age": 50}
    flags = {c["feature"]: c["estimated"] for c in ex.shape_model(shap, 0, 4, intake, est, 10)["contributions"]}
    assert flags == {"BMI": True, "heartRate": True, "cigsPerDay": True, "age": False}
    flags = {c["feature"]: c["estimated"] for c in ex.shape_model(shap, 0, 4, intake, [], 10)["contributions"]}
    assert not any(flags.values())


def test_labels_and_display_values(predictor):
    d = predictor.explain_detail(SCENARIOS[5][1])  # scenario 6: current smoker, 30 cigs/day, BP 168/102
    diseases, _ = ex.build_diseases(d, [], 30)
    cvd = {c["feature"]: c for c in diseases["cvd"]["contributions"]}
    assert (cvd["sysBP"]["label"], cvd["sysBP"]["displayValue"]) == ("Systolic BP", "168 mmHg")
    assert (cvd["currentSmoker"]["label"], cvd["currentSmoker"]["displayValue"]) == ("Current smoker", "yes")
    assert (cvd["cigsPerDay"]["label"], cvd["cigsPerDay"]["displayValue"]) == ("Cigarettes per day", "30")
    assert cvd["diabetes"]["label"] == "Diabetes screening result (model-estimated)"
    diab = {c["feature"]: c for c in diseases["diabetes"]["contributions"]}
    assert (diab["smoking_history"]["label"], diab["smoking_history"]["displayValue"]) == ("Smoking history", "current")
    assert "cigsPerDay" not in diab and "currentSmoker" not in diab
    for block in (diseases["diabetes"], diseases["cvd"]):
        for c in block["contributions"]:
            assert not any(ch.isdigit() for ch in c["label"]) and "cigs/day" not in c["displayValue"]


@pytest.mark.parametrize("sys_bp,dia_bp,sys_ex,dia_ex,level", [
    (139, 89, False, False, "Low"), (140, 89, True, False, "High"),
    (139, 90, False, True, "High"), (140, 90, True, True, "High")])
def test_hypertension_rule_block(predictor, sys_bp, dia_bp, sys_ex, dia_ex, level):
    intake = {**SCENARIOS[0][1], "sysBP": float(sys_bp), "diaBP": float(dia_bp)}
    block = ex.build_diseases(predictor.explain_detail(intake), [], 10)[0]["hypertension"]
    assert block == {"method": "rule", "riskLevel": level, "probability": None, "contributions": [],
                     "rule": {"sysBP": float(sys_bp), "diaBP": float(dia_bp), "sysThreshold": 140, "diaThreshold": 90,
                              "sysExceeds": sys_ex, "diaExceeds": dia_ex}}


def test_consistent_with_stored():
    cards = {"hypertension": {"riskLevel": "High", "probability": None},
             "diabetes": {"riskLevel": "Low", "probability": 1.0}, "cvd": {"riskLevel": "Medium", "probability": 20.0}}
    H, D, C = ("hypertension", "High", None), ("diabetes", "Low", 1.05), ("cvd", "Medium", 20.0)
    assert ex.consistent_with_stored(cards, []) is None
    assert ex.consistent_with_stored(cards, [H, D, C]) is True
    assert ex.consistent_with_stored(cards, [("diabetes", "Low", 1.2), H, C]) is False
    assert ex.consistent_with_stored(cards, [("cvd", "High", 20.0), H, D]) is False
    assert ex.consistent_with_stored(cards, [("hypertension", "High", 5.0), D, C]) is False
    for partial in ([H], [H, D], [D, C]):  # partial sets are never consistent, even if the rows match
        assert ex.consistent_with_stored(cards, partial) is False
    assert ex.consistent_with_stored(cards, [H, D, C, D]) is False  # duplicated row
    assert ex.consistent_with_stored(cards, [H, D, D]) is False  # three rows, wrong set


def test_predict_output_byte_identical_to_pre_task9(predictor):
    """predict() output on the 8 scenarios is byte-for-byte what the pre-Task-9 predictor produced."""
    out = [predictor.predict(i, generate_shap=True) for _, i in SCENARIOS]
    assert hashlib.sha256(json.dumps(out, sort_keys=True).encode()).hexdigest() == PREDICT_GOLDEN_SHA256


def test_explain_detail_is_read_only_and_matches_predict(predictor):
    for _, intake in SCENARIOS:
        before = json.dumps(intake, sort_keys=True)
        plain = predictor.predict(intake, generate_shap=True)
        detail = predictor.explain_detail(intake)
        assert json.dumps(plain, sort_keys=True) == json.dumps(detail["result"], sort_keys=True)
        assert json.dumps(intake, sort_keys=True) == before
        assert build_result_cards(intake, plain) == build_result_cards(intake, detail["result"])
