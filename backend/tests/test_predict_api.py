"""
API Integration Tests for POST /predict Endpoint (Week 6 — Task 2)
Tests the FastAPI prediction endpoint using TestClient on valid Task 1 payloads.
"""
import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


@pytest.fixture(scope="module", autouse=True)
def _login(asha_headers):
    client.headers.update(asha_headers)
    yield
    client.headers.pop("Authorization", None)

def test_predict_endpoint_valid_payload_1_normal_case():
    payload = {
        "patient_identity": {
            "patient_id": "PAT-1001",
            "name": "Ananya Sharma",
            "aadhaar": "9999-8888-7777",
            "asha_worker_id": "ASHA-042"
        },
        "clinical_intake": {
            "gender": "Female",
            "age": 45,
            "sysBP": 125.0,
            "diaBP": 82.0,
            "heart_disease": 0,
            "smoking_history": "never",
            "bmi": 24.5,
            "blood_glucose_level": 95.0,
            "heartRate": 72.0,
            "BPMeds": 0,
            "currentSmoker": 0,
            "cigsPerDay": 0.0
        }
    }

    response = client.post("/predict", json=payload)
    if response.status_code != 200:
        print("ERROR RESPONSE:", response.json())
    assert response.status_code == 200
    data = response.json()

    assert "hypertension" in data
    assert "diabetes" in data
    assert "cvd" in data

    # Hypertension checks
    assert data["hypertension"]["diseaseName"] == "Hypertension Risk"
    assert data["hypertension"]["riskLevel"] in ["High", "Low"]
    assert data["hypertension"]["probability"] is None  # Confirmed rule-based null
    assert isinstance(data["hypertension"]["factors"], list)

    # Diabetes checks
    assert data["diabetes"]["diseaseName"] == "Diabetes Risk"
    assert data["diabetes"]["riskLevel"] in ["High", "Medium", "Low"]
    assert isinstance(data["diabetes"]["probability"], (float, int))
    assert isinstance(data["diabetes"]["factors"], list)
    assert len(data["diabetes"]["factors"]) <= 3
    # Ensure plain-language factors (not raw SHAP arrays or dicts)
    for factor in data["diabetes"]["factors"]:
        assert isinstance(factor, str)
        assert "aadhaar" not in factor.lower()
        assert "name" not in factor.lower()

    # CVD checks
    assert data["cvd"]["diseaseName"] == "Cardiovascular (CVD) Risk"
    assert data["cvd"]["riskLevel"] in ["High", "Medium", "Low"]
    assert isinstance(data["cvd"]["probability"], (float, int))
    assert isinstance(data["cvd"]["factors"], list)
    assert len(data["cvd"]["factors"]) <= 3
    for factor in data["cvd"]["factors"]:
        assert isinstance(factor, str)
        assert "aadhaar" not in factor.lower()

def test_predict_endpoint_valid_payload_2_no_info():
    payload = {
        "clinical_intake": {
            "gender": "Male",
            "age": 60,
            "sysBP": 145.0,
            "diaBP": 92.0,
            "heart_disease": 1,
            "smoking_history": "No Info",  # Verbatim exact category
            "bmi": 29.0,
            "blood_glucose_level": 140.0,
            "heartRate": 80.0,
            "BPMeds": 1
        }
    }

    response = client.post("/predict", json=payload)
    assert response.status_code == 200
    data = response.json()

    assert data["hypertension"]["riskLevel"] == "High"
    assert data["hypertension"]["probability"] is None
    assert data["diabetes"]["diseaseName"] == "Diabetes Risk"
    assert data["cvd"]["diseaseName"] == "Cardiovascular (CVD) Risk"

def test_predict_endpoint_valid_payload_3_current_smoker_false_omitted_cigs():
    payload = {
        "clinical_intake": {
            "gender": "Other",
            "age": 35,
            "sysBP": 118.0,
            "diaBP": 78.0,
            "heart_disease": 0,
            "smoking_history": "not current",  # Verbatim exact category
            "bmi": 22.0,
            "blood_glucose_level": 88.0,
            "heartRate": 68.0,
            "BPMeds": 0,
            "currentSmoker": 0
            # cigsPerDay omitted
        }
    }

    response = client.post("/predict", json=payload)
    assert response.status_code == 200
    data = response.json()

    assert data["hypertension"]["riskLevel"] == "Low"
    assert data["hypertension"]["probability"] is None
    assert "factors" in data["diabetes"]
    assert "factors" in data["cvd"]


# ---------------------------------------------------------------------------
# Task 6: response-shape snapshot, threshold consistency, factor selection, identity
# ---------------------------------------------------------------------------
import json
import os

from app.routers import predict as predict_router

V2 = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "app", "ml", "artifacts", "v2")
with open(os.path.join(V2, "diabetes_meta.json"), encoding="utf-8") as _f:
    DIAB_T = json.load(_f)["thresholds"]
with open(os.path.join(V2, "cvd_meta.json"), encoding="utf-8") as _f:
    CVD_T = json.load(_f)["thresholds"]

IDENTITY = {"patient_id": "PAT-1001", "name": "Ananya Sharma", "aadhaar": "9999-8888-7777",
            "asha_worker_id": "ASHA-042"}
IDENTITY_WORDS = ["ananya", "sharma", "9999-8888", "pat-1001", "asha-042", "aadhaar", "patient_id",
                  "asha_worker_id"]

# made-up profiles spanning low to high risk
PROFILES = {
    "young_healthy": dict(gender="Female", age=25, sysBP=112.0, diaBP=72.0, heart_disease=0,
                          smoking_history="never", bmi=21.5, blood_glucose_level=85.0, heartRate=68.0, BPMeds=0),
    "middle_aged": dict(gender="Male", age=48, sysBP=128.0, diaBP=84.0, heart_disease=0,
                        smoking_history="former", bmi=27.0, blood_glucose_level=130.0, heartRate=76.0, BPMeds=0),
    "high_risk_older": dict(gender="Male", age=66, sysBP=162.0, diaBP=98.0, heart_disease=1,
                            smoking_history="current", bmi=33.0, blood_glucose_level=230.0, heartRate=84.0,
                            BPMeds=1, cigsPerDay=20.0),
}


def _post(profile, identity=True):
    body = {"clinical_intake": dict(profile)}
    if identity:
        body["patient_identity"] = IDENTITY
    r = client.post("/predict", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def _band(p, t):
    return "Low" if p < t["t_screen"] else ("Medium" if p < t["t_high"] else "High")


@pytest.fixture(scope="module", params=list(PROFILES))
def profile_result(request):
    return request.param, _post(PROFILES[request.param])


def test_response_key_snapshot(profile_result):
    _, data = profile_result
    assert set(data) == {"hypertension", "diabetes", "cvd"}
    for k in data:
        # probabilityLabel and method are additive (Task 7)
        assert set(data[k]) == {"diseaseName", "riskLevel", "probability", "probabilityLabel", "method",
                                "factors", "recommendation"}
    assert data["hypertension"]["probability"] is None
    assert data["hypertension"]["probabilityLabel"] is None and data["hypertension"]["method"] == "rule"
    assert data["diabetes"]["method"] == data["cvd"]["method"] == "model"


def test_risk_level_matches_probability_and_frozen_thresholds(profile_result):
    _, data = profile_result
    for key, t in (("diabetes", DIAB_T), ("cvd", CVD_T)):
        p = data[key]["probability"]
        assert isinstance(p, float) and 0.0 <= p <= 100.0
        assert data[key]["riskLevel"] in ("Low", "Medium", "High")
        # probability is rounded to 0.1 %, so skip the check only when it sits on a threshold
        if all(abs(p / 100 - t[k]) > 0.0006 for k in ("t_screen", "t_high")):
            assert data[key]["riskLevel"] == _band(p / 100, t)


def test_factors_and_identity(profile_result):
    _, data = profile_result
    for key in ("hypertension", "diabetes", "cvd"):
        assert len(data[key]["factors"]) <= 3
        assert all(isinstance(f, str) and f for f in data[key]["factors"])
    assert len(data["diabetes"]["factors"]) >= 1 and len(data["cvd"]["factors"]) >= 1
    blob = json.dumps(data).lower()
    assert not [w for w in IDENTITY_WORDS if w in blob]


def test_factors_not_misleading_history_wording(profile_result):
    _, data = profile_result
    blob = json.dumps(data)
    assert "Diagnosed Diabetes" not in blob and "Diabetes History" not in blob
    assert "Blood Pressure History" not in blob


def test_medium_high_factors_come_from_positive_shap(profile_result):
    name, data = profile_result
    raw = PROFILES[name]
    from app.schemas.features import ClinicalIntake
    intake_dict = ClinicalIntake(**raw).to_raw_dict()
    res = predict_router.get_predictor().predict(intake_dict, generate_shap=True)
    d = res["derived_inputs"]
    intake = {**intake_dict, "hypertension": d["hypertension"], "prevalentHyp": d["prevalentHyp"],
              "diabetes": d["diabetes_flag_for_cvd"]}
    checked = 0
    for key in ("diabetes", "cvd"):
        if data[key]["riskLevel"] == "Low":
            continue
        pos = sorted((e for e in res[key]["shap_explanations"] if e["shap_value"] > 0),
                     key=lambda e: -e["shap_value"])
        pos_text = []
        for e in pos:
            s = predict_router._format_plain_language_factor(e["feature"], e["value"], intake)
            if s not in pos_text:
                pos_text.append(s)
        n = min(3, len(pos_text))
        assert data[key]["factors"][:n] == pos_text[:n]
        checked += 1
    if name == "high_risk_older":
        assert checked == 2  # both should be Medium/High for this profile


def test_profiles_cover_low_and_high_bands():
    low = _post(PROFILES["young_healthy"])
    high = _post(PROFILES["high_risk_older"])
    assert low["diabetes"]["riskLevel"] == "Low" and low["cvd"]["riskLevel"] == "Low"
    assert high["diabetes"]["riskLevel"] == "High" and high["cvd"]["riskLevel"] == "High"
    assert low["diabetes"]["probability"] < high["diabetes"]["probability"]
    assert low["cvd"]["probability"] < high["cvd"]["probability"]


def test_identity_does_not_change_result():
    with_id = _post(PROFILES["middle_aged"], identity=True)
    without_id = _post(PROFILES["middle_aged"], identity=False)
    assert with_id == without_id


def test_predict_requires_token():
    anon = TestClient(app)
    assert anon.post("/predict", json={}).status_code == 401
    assert anon.post("/predict", json={}, headers={"Authorization": "Bearer not-a-token"}).status_code == 401
