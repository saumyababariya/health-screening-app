"""
Task 6 tests: HealthScreeningPredictor on the portable v2 models.
No joblib, pickle or old artifacts are used. Profiles are made up.
"""
import copy
import statistics
import time

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.ml.portable_models import PortableCVDModel, PortableDiabetesModel, encode_diabetes_input
from app.ml.predictor import HealthScreeningPredictor
from app.routers import predict as predict_router
from app.schemas.features import ClinicalIntake

BASE = dict(gender="Female", age=55, heart_disease=0, smoking_history="never", bmi=28.5,
            blood_glucose_level=110.0, sysBP=145.0, diaBP=85.0, heartRate=75.0, BPMeds=0,
            sex=0, currentSmoker=0, cigsPerDay=0.0, BMI=28.5, glucose=110.0)
IDENTITY = {"patient_id": "PAT-1", "name": "Test Person", "aadhaar": "1111-2222-3333", "asha_worker_id": "ASHA-9"}
IDENTITY_FRAGMENTS = {"aadhaar", "name", "patient_id", "asha_worker_id", "patient", "asha"}


@pytest.fixture(scope="module")
def predictor():
    p = HealthScreeningPredictor()
    p.load_artifacts()
    return p


@pytest.fixture(scope="module")
def dm():
    return PortableDiabetesModel()


@pytest.fixture(scope="module")
def cm():
    return PortableCVDModel()


def test_input_dict_not_mutated(predictor):
    raw = {**BASE, "hypertension": 0, "prevalentHyp": 0, "diabetes": 0, **IDENTITY}
    before = copy.deepcopy(raw)
    predictor.predict(raw, generate_shap=True)
    assert raw == before


def test_derived_inputs(predictor):
    hi = predictor.predict({**BASE, "sysBP": 150.0, "diaBP": 80.0})
    lo = predictor.predict({**BASE, "sysBP": 120.0, "diaBP": 80.0})
    assert hi["hypertension_rule_result"] == 1
    assert hi["derived_inputs"]["hypertension"] == 1 and hi["derived_inputs"]["prevalentHyp"] == 1
    assert lo["hypertension_rule_result"] == 0
    assert lo["derived_inputs"]["hypertension"] == 0 and lo["derived_inputs"]["prevalentHyp"] == 0
    assert set(hi["derived_inputs"]) == {"hypertension", "prevalentHyp", "diabetes_flag_for_cvd"}
    assert hi["derived_inputs"]["diabetes_flag_for_cvd"] in (0, 1)
    assert set(hi) == {"hypertension_rule_result", "diabetes", "cvd", "derived_inputs"}
    assert set(hi["diabetes"]) == {"predicted_class", "model_probability", "is_positive", "risk_band"}


def test_rule_overrides_supplied_hypertension(predictor):
    ref_hi = predictor.predict({**BASE, "sysBP": 150.0, "diaBP": 95.0})
    ref_lo = predictor.predict({**BASE, "sysBP": 115.0, "diaBP": 75.0})
    wrong_lo = predictor.predict({**BASE, "sysBP": 150.0, "diaBP": 95.0, "hypertension": 0, "prevalentHyp": 0})
    wrong_hi = predictor.predict({**BASE, "sysBP": 115.0, "diaBP": 75.0, "hypertension": 1, "prevalentHyp": 1})
    assert wrong_lo == ref_hi
    assert wrong_hi == ref_lo


def test_cvd_diabetes_flag_switches_exactly_at_threshold(predictor, cm, monkeypatch):
    t = cm.diabetes_flag_threshold
    assert t == 0.21
    cvd_probs = {}
    for label, p in (("below", t - 1e-9), ("at", t), ("above", t + 1e-9)):
        monkeypatch.setattr(predictor.diabetes_model, "predict_proba_calibrated", lambda feats, p=p: p)
        res = predictor.predict(BASE)
        cvd_probs[label] = res["cvd"]["model_probability"]
        assert res["derived_inputs"]["diabetes_flag_for_cvd"] == (0 if label == "below" else 1)
    assert cvd_probs["at"] == cvd_probs["above"] > cvd_probs["below"]
    # and the CVD input really is the flag
    feats = {n: float(BASE[n]) for n in cm.feature_names if n not in ("prevalentHyp", "diabetes")}
    feats["prevalentHyp"] = 1.0
    assert cvd_probs["at"] == cm.predict_proba_calibrated({**feats, "diabetes": 1.0})
    assert cvd_probs["below"] == cm.predict_proba_calibrated({**feats, "diabetes": 0.0})


@pytest.mark.parametrize("key,model_attr", [("diabetes", "diabetes_model"), ("cvd", "cvd_model")])
def test_band_boundaries(predictor, monkeypatch, key, model_attr):
    model = getattr(predictor, model_attr)
    ts, th = model.t_screen, model.t_high
    cases = [(ts - 1e-9, "Low", 0), (ts, "Medium", 1), (ts + 1e-9, "Medium", 1),
             (th - 1e-9, "Medium", 1), (th, "High", 1), (th + 1e-9, "High", 1)]
    for p, band, cls in cases:
        monkeypatch.setattr(model, "predict_proba_calibrated", lambda feats, p=p: p)
        res = predictor.predict(BASE)[key]
        assert res["risk_band"] == band, p
        assert res["predicted_class"] == cls and res["is_positive"] == (cls == 1)
        assert res["model_probability"] == p


def test_probabilities_equal_direct_model_calls(predictor, dm, cm):
    res = predictor.predict(BASE)
    d_in = {**BASE, "hypertension": 1, "prevalentHyp": 1}
    d_prob = dm.predict_proba_calibrated(encode_diabetes_input(d_in))
    assert res["diabetes"]["model_probability"] == d_prob
    assert res["diabetes"]["risk_band"] == dm.band(d_prob)
    c_in = {**d_in, "diabetes": cm.diabetes_flag(d_prob)}
    c_prob = cm.predict_proba_calibrated({n: c_in[n] for n in cm.feature_names})
    assert res["cvd"]["model_probability"] == c_prob
    assert res["cvd"]["risk_band"] == cm.band(c_prob)
    assert res["derived_inputs"]["diabetes_flag_for_cvd"] == c_in["diabetes"]


def test_shap_lists_in_stored_order(predictor, dm, cm):
    res = predictor.predict(BASE, generate_shap=True)
    d, c = res["diabetes"]["shap_explanations"], res["cvd"]["shap_explanations"]
    assert [e["feature"] for e in d] == dm.feature_names and len(d) == 14
    assert [e["feature"] for e in c] == cm.feature_names and len(c) == 12
    assert all(set(e) == {"feature", "value", "shap_value"} for e in d + c)
    assert "shap_explanations" not in predictor.predict(BASE)["diabetes"]


def test_explainers_built_at_load(predictor):
    assert predictor.diabetes_explainer is not None and predictor.cvd_explainer is not None
    assert predictor.diabetes_explainer is predictor.diabetes_model._explainer


def test_identity_keys_never_reach_features_or_shap(predictor, dm, cm, monkeypatch):
    seen = []
    orig_d, orig_c = dm.predict_proba_calibrated, cm.predict_proba_calibrated
    monkeypatch.setattr(predictor.diabetes_model, "predict_proba_calibrated",
                        lambda f: (seen.append(set(f)), orig_d(f))[1])
    monkeypatch.setattr(predictor.cvd_model, "predict_proba_calibrated",
                        lambda f: (seen.append(set(f)), orig_c(f))[1])
    with_id = predictor.predict({**BASE, **IDENTITY}, generate_shap=True)
    without = predictor.predict(BASE, generate_shap=True)
    assert with_id == without
    allowed = set(dm.feature_names) | set(cm.feature_names)
    assert all(s <= allowed for s in seen)
    names = {e["feature"].lower() for k in ("diabetes", "cvd") for e in with_id[k]["shap_explanations"]}
    assert not [n for n in names for frag in IDENTITY_FRAGMENTS if frag in n]


def test_deterministic(predictor):
    runs = [predictor.predict(BASE, generate_shap=True) for _ in range(5)]
    assert all(r == runs[0] for r in runs)


@pytest.mark.parametrize("field", ["gender", "age", "heart_disease", "smoking_history", "bmi",
                                   "blood_glucose_level", "sysBP", "diaBP", "sex", "currentSmoker",
                                   "cigsPerDay", "BPMeds", "BMI", "heartRate", "glucose"])
def test_missing_field_raises_value_error(predictor, field):
    raw = {k: v for k, v in BASE.items() if k != field}
    with pytest.raises(ValueError, match=field):
        predictor.predict(raw)
    with pytest.raises(ValueError, match=field):
        predictor.predict({**BASE, field: None})


def test_router_passes_no_identity_fields(monkeypatch, asha_headers):
    calls = []
    real = predict_router.get_predictor()

    class Spy:
        def predict(self, raw, generate_shap=False):
            calls.append(copy.deepcopy(raw))
            return real.predict(raw, generate_shap=generate_shap)

    monkeypatch.setattr(predict_router, "get_predictor", lambda: Spy())
    intake = {k: v for k, v in BASE.items() if k not in ("sex", "currentSmoker", "cigsPerDay", "BMI", "glucose")}
    r = TestClient(app).post("/predict", json={"patient_identity": IDENTITY, "clinical_intake": intake},
                                       headers=asha_headers)
    assert r.status_code == 200, r.text
    assert len(calls) == 1
    assert set(calls[0]) == set(ClinicalIntake(**intake).to_raw_dict())
    assert not set(calls[0]) & set(IDENTITY)
    text = repr(calls[0]).lower()
    assert not [v for v in IDENTITY.values() if v.lower() in text]


def test_single_request_latency_after_warmup(predictor, asha_headers):
    predictor.predict(BASE, generate_shap=True)  # warm-up
    times = []
    for _ in range(20):
        t0 = time.perf_counter()
        predictor.predict(BASE, generate_shap=True)
        times.append(time.perf_counter() - t0)
    client = TestClient(app, headers=asha_headers)
    body = {"clinical_intake": {k: v for k, v in BASE.items()
                                if k not in ("sex", "currentSmoker", "cigsPerDay", "BMI", "glucose")}}
    client.post("/predict", json=body)
    api = []
    for _ in range(10):
        t0 = time.perf_counter()
        assert client.post("/predict", json=body).status_code == 200
        api.append(time.perf_counter() - t0)
    print(f"\nLATENCY predictor.predict(shap): median {statistics.median(times) * 1000:.1f} ms, "
          f"max {max(times) * 1000:.1f} ms | POST /predict: median {statistics.median(api) * 1000:.1f} ms, "
          f"max {max(api) * 1000:.1f} ms")
    assert max(times) < 2.0 and max(api) < 2.0
