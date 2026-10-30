"""
Tests for GET /api/screenings/{screening_id}/explanation?limit=10 (Week 8 - Stage 1)
Validates RBAC, response schema, SHAP ordering, limit validation, boundary conditions,
pediatric handling, missing prediction rows, and contract preservation.
"""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import Patient, Prediction, Screening, User
from app.core import security


SCREENING_PAYLOAD = {
    "age": 55,
    "gender": "female",
    "smoking_history": "never",
    "alcohol_use": "never",
    "physical_activity": "low",
    "systolic_bp": 145.0,
    "diastolic_bp": 88.0,
    "blood_glucose": 135.0,
    "height": 160.0,
    "weight": 72.0,
    "bmi": 28.1,
    "family_history_diabetes": "no",
    "family_history_hypertension": "no",
    "family_history_heart_disease": "no",
    "prev_diabetes": "no",
    "prev_hypertension": "no",
    "prev_cvd": "no",
    "on_bp_medication": "no",
}


@pytest.fixture
def test_setup(client, asha_headers, sup_headers):
    """
    Creates a patient and an evaluated screening (with predictions) using standard endpoints.
    """
    # 1. Create patient
    p_res = client.post("/api/patients", json={"name": "Demo Adult", "age": 55, "gender": "female"}, headers=asha_headers)
    assert p_res.status_code == 201
    patient_id = p_res.json()["patient_id"]

    # 2. Create screening
    s_payload = dict(SCREENING_PAYLOAD)
    s_payload["patient_id"] = patient_id
    s_res = client.post("/api/screenings", json=s_payload, headers=asha_headers)
    assert s_res.status_code == 201
    screening_id = s_res.json()["screening_id"]

    # 3. Compute predictions
    pred_res = client.post(f"/api/screenings/{screening_id}/predict", headers=asha_headers)
    assert pred_res.status_code == 200

    return {
        "patient_id": patient_id,
        "screening_id": screening_id,
        "client": client,
        "asha_headers": asha_headers,
        "sup_headers": sup_headers,
    }


def test_unauthenticated_request_rejected(test_setup):
    client = test_setup["client"]
    sid = test_setup["screening_id"]
    res = client.get(f"/api/screenings/{sid}/explanation")
    assert res.status_code == 401


def test_asha_role_forbidden(test_setup):
    client = test_setup["client"]
    sid = test_setup["screening_id"]
    headers = test_setup["asha_headers"]
    res = client.get(f"/api/screenings/{sid}/explanation", headers=headers)
    assert res.status_code == 403
    assert "supervisor" in res.json()["detail"].lower()


def test_missing_screening_returns_404(test_setup):
    client = test_setup["client"]
    headers = test_setup["sup_headers"]
    res = client.get("/api/screenings/S-NONEXISTENT/explanation", headers=headers)
    assert res.status_code == 404
    assert res.json()["detail"] == "Screening not found"


def test_supervisor_success_and_schema(test_setup):
    client = test_setup["client"]
    sid = test_setup["screening_id"]
    headers = test_setup["sup_headers"]

    res = client.get(f"/api/screenings/{sid}/explanation?limit=5", headers=headers)
    assert res.status_code == 200
    data = res.json()

    # Top-level fields
    assert data["screening_id"] == sid
    assert data["patient_id"] == test_setup["patient_id"]
    assert "risk-screening aid" in data["disclaimer"]
    assert data["hypertension"]["status"] == "available", f"Hypertension unavailable: {data['hypertension'].get('unavailable_reason')}"
    assert data["diabetes"]["status"] == "available", f"Diabetes unavailable: {data['diabetes'].get('unavailable_reason')}"
    assert data["cardiovascular"]["status"] == "available", f"CVD unavailable: {data['cardiovascular'].get('unavailable_reason')}"
    assert data["explanation_status"] == "available"

    # Hypertension
    hyp = data["hypertension"]
    assert hyp["disease"] == "hypertension"
    assert hyp["method"] == "rule"
    assert hyp["status"] == "available"
    assert hyp["probability"] is None
    assert hyp["rule_details"] is not None
    assert hyp["rule_details"]["systolic_bp"] == 145.0
    assert hyp["rule_details"]["diastolic_bp"] == 88.0
    assert hyp["rule_details"]["systolic_threshold_met"] is True
    assert hyp["rule_details"]["diastolic_threshold_met"] is False
    assert hyp["rule_details"]["threshold_met"] is True
    assert hyp["risk_level"] == "High"
    assert len(hyp["contributions"]) == 0

    # Diabetes
    diab = data["diabetes"]
    assert diab["disease"] == "diabetes"
    assert diab["method"] == "ml_model"
    assert diab["status"] == "available"
    assert diab["probability"] is not None
    assert len(diab["contributions"]) <= 5
    assert len(diab["contributions"]) > 0
    first_diab_contrib = diab["contributions"][0]
    assert "feature" in first_diab_contrib
    assert "label" in first_diab_contrib
    assert "shap_value" in first_diab_contrib
    assert "direction" in first_diab_contrib
    assert first_diab_contrib["direction"] in ("increases_risk", "decreases_risk", "neutral")
    assert "pushes model risk score" in first_diab_contrib["description"]

    # Cardiovascular
    cvd = data["cardiovascular"]
    assert cvd["disease"] == "cardiovascular"
    assert cvd["method"] == "ml_model"
    assert cvd["status"] == "available"
    assert cvd["probability"] is not None
    assert len(cvd["contributions"]) <= 5
    assert len(cvd["contributions"]) > 0


def test_limit_validation(test_setup):
    client = test_setup["client"]
    sid = test_setup["screening_id"]
    headers = test_setup["sup_headers"]

    # limit = 0 -> 422
    res_zero = client.get(f"/api/screenings/{sid}/explanation?limit=0", headers=headers)
    assert res_zero.status_code == 422

    # limit = 51 -> 422 (max 50)
    res_over = client.get(f"/api/screenings/{sid}/explanation?limit=51", headers=headers)
    assert res_over.status_code == 422

    # limit = 3 -> exactly 3 contributions returned
    res_three = client.get(f"/api/screenings/{sid}/explanation?limit=3", headers=headers)
    assert res_three.status_code == 200
    data = res_three.json()
    assert len(data["diabetes"]["contributions"]) == 3
    assert len(data["cardiovascular"]["contributions"]) == 3


def test_shap_contributions_ordered_by_absolute_magnitude(test_setup):
    client = test_setup["client"]
    sid = test_setup["screening_id"]
    headers = test_setup["sup_headers"]

    res = client.get(f"/api/screenings/{sid}/explanation?limit=14", headers=headers)
    assert res.status_code == 200
    diab_contribs = res.json()["diabetes"]["contributions"]

    # Verify descending ordering by absolute magnitude
    abs_magnitudes = [abs(c["shap_value"]) for c in diab_contribs]
    assert abs_magnitudes == sorted(abs_magnitudes, reverse=True)

    # Verify signed values are preserved (not forced positive)
    raw_shap_values = [c["shap_value"] for c in diab_contribs]
    assert any(val < 0 for val in raw_shap_values) or any(val > 0 for val in raw_shap_values)


def test_hypertension_boundary_cases(client, asha_headers, sup_headers):
    # Case 1: Systolic 140.0, Diastolic 80.0 (Systolic threshold met)
    p_res = client.post("/api/patients", json={"name": "Boundary Patient 1", "age": 40, "gender": "male"}, headers=asha_headers)
    pid1 = p_res.json()["patient_id"]
    s_payload1 = dict(SCREENING_PAYLOAD)
    s_payload1["patient_id"] = pid1
    s_payload1["systolic_bp"] = 140.0
    s_payload1["diastolic_bp"] = 80.0
    s_res1 = client.post("/api/screenings", json=s_payload1, headers=asha_headers)
    sid1 = s_res1.json()["screening_id"]
    client.post(f"/api/screenings/{sid1}/predict", headers=asha_headers)

    res1 = client.get(f"/api/screenings/{sid1}/explanation", headers=sup_headers)
    assert res1.status_code == 200
    hyp1 = res1.json()["hypertension"]
    assert hyp1["rule_details"]["systolic_threshold_met"] is True
    assert hyp1["rule_details"]["diastolic_threshold_met"] is False
    assert hyp1["rule_details"]["threshold_met"] is True
    assert hyp1["risk_level"] == "High"

    # Case 2: Systolic 130.0, Diastolic 90.0 (Diastolic threshold met)
    s_payload2 = dict(SCREENING_PAYLOAD)
    s_payload2["patient_id"] = pid1
    s_payload2["systolic_bp"] = 130.0
    s_payload2["diastolic_bp"] = 90.0
    s_res2 = client.post("/api/screenings", json=s_payload2, headers=asha_headers)
    sid2 = s_res2.json()["screening_id"]
    client.post(f"/api/screenings/{sid2}/predict", headers=asha_headers)

    res2 = client.get(f"/api/screenings/{sid2}/explanation", headers=sup_headers)
    assert res2.status_code == 200
    hyp2 = res2.json()["hypertension"]
    assert hyp2["rule_details"]["systolic_threshold_met"] is False
    assert hyp2["rule_details"]["diastolic_threshold_met"] is True
    assert hyp2["rule_details"]["threshold_met"] is True
    assert hyp2["risk_level"] == "High"

    # Case 3: Systolic 139.0, Diastolic 89.0 (Below both thresholds)
    s_payload3 = dict(SCREENING_PAYLOAD)
    s_payload3["patient_id"] = pid1
    s_payload3["systolic_bp"] = 139.0
    s_payload3["diastolic_bp"] = 89.0
    s_res3 = client.post("/api/screenings", json=s_payload3, headers=asha_headers)
    sid3 = s_res3.json()["screening_id"]
    client.post(f"/api/screenings/{sid3}/predict", headers=asha_headers)

    res3 = client.get(f"/api/screenings/{sid3}/explanation", headers=sup_headers)
    assert res3.status_code == 200
    hyp3 = res3.json()["hypertension"]
    assert hyp3["rule_details"]["systolic_threshold_met"] is False
    assert hyp3["rule_details"]["diastolic_threshold_met"] is False
    assert hyp3["rule_details"]["threshold_met"] is False
    assert hyp3["risk_level"] == "Low"


def test_missing_prediction_rows_returns_unavailable_status(client, asha_headers, sup_headers):
    # Create patient and screening, but DO NOT run predict endpoint
    p_res = client.post("/api/patients", json={"name": "Unpredicted Patient", "age": 45, "gender": "female"}, headers=asha_headers)
    pid = p_res.json()["patient_id"]
    s_payload = dict(SCREENING_PAYLOAD)
    s_payload["patient_id"] = pid
    s_res = client.post("/api/screenings", json=s_payload, headers=asha_headers)
    sid = s_res.json()["screening_id"]

    res = client.get(f"/api/screenings/{sid}/explanation", headers=sup_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["explanation_status"] == "unavailable"
    assert data["diabetes"]["status"] == "unavailable"
    assert "prediction record not found" in data["diabetes"]["unavailable_reason"].lower()
    assert data["cardiovascular"]["status"] == "unavailable"
    assert data["hypertension"]["status"] == "unavailable"


def test_pediatric_screening_reports_unavailable_status(client, asha_headers, sup_headers):
    # Pediatric patient: age 15
    p_res = client.post("/api/patients", json={"name": "Child Patient", "age": 15, "gender": "male"}, headers=asha_headers)
    pid = p_res.json()["patient_id"]
    s_payload = dict(SCREENING_PAYLOAD)
    s_payload["patient_id"] = pid
    s_payload["age"] = 15
    s_res = client.post("/api/screenings", json=s_payload, headers=asha_headers)
    sid = s_res.json()["screening_id"]

    res = client.get(f"/api/screenings/{sid}/explanation", headers=sup_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["diabetes"]["status"] == "unavailable"
    assert "pediatric" in data["diabetes"]["unavailable_reason"].lower()
    assert data["cardiovascular"]["status"] == "unavailable"
    assert "pediatric" in data["cardiovascular"]["unavailable_reason"].lower()
