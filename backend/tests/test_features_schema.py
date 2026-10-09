"""
Tests for Clinical Intake and Feature Schema Validation (Week 6 — Task 1)
"""
import pytest
from pydantic import ValidationError
from backend.app.schemas.features import PatientIdentity, ClinicalIntake, PredictRequest

def test_valid_payload_1_normal_case():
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
    
    req = PredictRequest(**payload)
    assert req.clinical_intake.gender == "Female"
    assert req.clinical_intake.smoking_history == "never"
    
    raw_dict = req.to_raw_predictor_dict()
    assert "patient_id" not in raw_dict
    assert "name" not in raw_dict
    assert "aadhaar" not in raw_dict
    assert raw_dict["sex"] == 0
    assert raw_dict["BMI"] == 24.5
    assert raw_dict["glucose"] == 95.0

def test_valid_payload_2_no_info_smoking_history():
    payload = {
        "gender": "Male",
        "age": 60,
        "sysBP": 135.0,
        "diaBP": 88.0,
        "heart_disease": 1,
        "smoking_history": "No Info",  # Exact literal verbatim
        "bmi": 29.0,
        "blood_glucose_level": 140.0,
        "heartRate": 80.0,
        "BPMeds": 1
    }
    
    intake = ClinicalIntake(**payload)
    assert intake.smoking_history == "No Info"
    assert intake.sex == 1
    assert intake.BMI == 29.0
    assert intake.glucose == 140.0
    assert intake.currentSmoker == 0

def test_valid_payload_3_current_smoker_false_cigsperday_omitted():
    payload = {
        "gender": "Other",
        "age": 35,
        "sysBP": 118.0,
        "diaBP": 78.0,
        "heart_disease": 0,
        "smoking_history": "not current",  # Exact literal verbatim
        "bmi": 22.0,
        "blood_glucose_level": 88.0,
        "heartRate": 68.0,
        "BPMeds": 0,
        "currentSmoker": 0
        # cigsPerDay is omitted
    }
    
    intake = ClinicalIntake(**payload)
    assert intake.smoking_history == "not current"
    assert intake.currentSmoker == 0
    assert intake.cigsPerDay == 0.0

def test_invalid_payload_diastolic_bp_300_rejection():
    payload = {
        "gender": "Male",
        "age": 50,
        "sysBP": 140.0,
        "diaBP": 300.0,  # Physiologically implausible!
        "heart_disease": 0,
        "smoking_history": "former",
        "bmi": 26.0,
        "blood_glucose_level": 110.0,
        "heartRate": 75.0,
        "BPMeds": 0
    }
    
    with pytest.raises(ValidationError) as exc_info:
        ClinicalIntake(**payload)
        
    errors = str(exc_info.value)
    assert "diaBP" in errors or "Diastolic Blood Pressure" in errors or "300" in errors
    print("\nConfirmed Rejection Error Output:")
    print(errors)
