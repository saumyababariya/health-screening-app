"""
Tests for the portable v2 models. Uses ONLY the v2 JSON files and golden_vectors.json:
no joblib/pickle, no final_models, no ml/ folder.
"""
import json
import os

import pytest

from app.ml.portable_models import PortableCVDModel, PortableDiabetesModel, encode_diabetes_input

V2 = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "ml", "artifacts", "v2")
TOL = 1e-6
IDENTITY = {"aadhaar", "name", "patient_id", "asha_worker_id"}


@pytest.fixture(scope="module")
def golden():
    with open(os.path.join(V2, "golden_vectors.json"), encoding="utf-8") as f:
        return json.load(f)


@pytest.fixture(scope="module")
def models():
    return {"diabetes": PortableDiabetesModel(), "cvd": PortableCVDModel()}


@pytest.mark.parametrize("name", ["diabetes", "cvd"])
def test_golden_vectors(name, golden, models):
    m = models[name]
    assert len(golden[name]) == 30
    for g in golden[name]:
        p = m.predict_proba_calibrated(g["features"])
        assert abs(p - g["expected_probability"]) <= TOL
        assert 0.0 <= p <= 1.0
        assert m.band(p) == g["expected_band"]


def test_band_edges(models):
    m = models["diabetes"]
    assert m.band(m.t_screen - 1e-9) == "Low"
    assert m.band(m.t_screen) == "Medium"
    assert m.band(m.t_high - 1e-9) == "Medium"
    assert m.band(m.t_high) == "High"


def test_encode_diabetes_input_all_categories(models):
    cats = models["diabetes"].meta["categorical_inputs"]
    base = {"age": 50, "hypertension": 0, "heart_disease": 0, "bmi": 27.0, "blood_glucose_level": 120}
    for g in cats["gender"]:
        for s in cats["smoking_history"]:
            enc = encode_diabetes_input({**base, "gender": g, "smoking_history": s})
            assert list(enc) == models["diabetes"].feature_names
            assert enc[f"gender_{g}"] == 1.0 and enc[f"smoking_history_{s}"] == 1.0
            assert sum(v for k, v in enc.items() if k.startswith("gender_")) == 1.0
            assert sum(v for k, v in enc.items() if k.startswith("smoking_history_")) == 1.0
            assert 0.0 <= models["diabetes"].predict_proba_calibrated(enc) <= 1.0


def test_encode_diabetes_input_rejects_unknown(models):
    base = {"age": 50, "hypertension": 0, "heart_disease": 0, "bmi": 27.0, "blood_glucose_level": 120,
            "gender": "Female", "smoking_history": "never"}
    with pytest.raises(ValueError):
        encode_diabetes_input({**base, "gender": "Robot"})
    with pytest.raises(ValueError):
        encode_diabetes_input({**base, "smoking_history": "sometimes"})
    with pytest.raises(ValueError):
        encode_diabetes_input({k: v for k, v in base.items() if k != "bmi"})


def test_missing_feature_raises(models):
    with pytest.raises(ValueError):
        models["cvd"].predict_proba_calibrated({"age": 50})


def test_calibrated_monotone_in_raw_output(models):
    m = models["diabetes"]
    profile = {"age": 55, "hypertension": 1, "heart_disease": 0, "bmi": 30.0, "gender": "Male", "smoking_history": "never"}
    pairs = []
    for glucose in range(80, 301, 5):
        enc = encode_diabetes_input({**profile, "blood_glucose_level": glucose})
        raw = m.predict_raw(enc)
        cal = m.calibrate(raw)
        assert 0.0 <= raw <= 1.0 and 0.0 <= cal <= 1.0
        pairs.append((raw, cal))
    pairs.sort()
    assert all(b[1] >= a[1] - 1e-12 for a, b in zip(pairs, pairs[1:]))
    # also monotone for the CVD calibrator over a sweep of raw probabilities
    c = models["cvd"]
    cal = [c.calibrate(r / 100) for r in range(0, 101)]
    assert all(b >= a - 1e-12 for a, b in zip(cal, cal[1:])) and all(0 <= v <= 1 for v in cal)


@pytest.mark.parametrize("name", ["diabetes", "cvd"])
def test_shap_structure(name, golden, models):
    pytest.importorskip("shap")
    m = models[name]
    contrib = m.explain(golden[name][0]["features"])
    assert [c["feature"] for c in contrib] == m.feature_names
    assert not {c["feature"].lower() for c in contrib} & IDENTITY
    assert all(set(c) == {"feature", "value", "shap_value"} for c in contrib)


def test_cvd_diabetes_flag_rule(models):
    c = models["cvd"]
    t = c.diabetes_flag_threshold
    assert c.diabetes_flag(t) == 1 and c.diabetes_flag(t - 1e-9) == 0
