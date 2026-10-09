"""
API Integration Tests for POST /predict Endpoint (Week 6 — Task 2)
Tests the FastAPI prediction endpoint using TestClient on valid Task 1 payloads.
"""
import pytest
from fastapi.testclient import TestClient
from backend.app.main import app

client = TestClient(app)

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
