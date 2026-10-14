"""
Test ML Pipeline (Week 5 — Task 4)
"""
import pytest
from app.ml.rules import calculate_hypertension
from app.ml.predictor import HealthScreeningPredictor

def test_hypertension_positive_sys():
    assert calculate_hypertension(145, 80) == 1

def test_hypertension_positive_dia():
    assert calculate_hypertension(120, 95) == 1

def test_hypertension_negative():
    assert calculate_hypertension(120, 80) == 0

def test_hypertension_invalid():
    with pytest.raises(ValueError):
        calculate_hypertension("high", 80)
    with pytest.raises(ValueError):
        calculate_hypertension(-10, 80)

def test_artifacts_load():
    predictor = HealthScreeningPredictor()
    predictor.load_artifacts()
    
    assert predictor.diabetes_model is not None
    assert predictor.cvd_model is not None
    assert predictor.diabetes_explainer is not None
    assert predictor.cvd_explainer is not None

def test_full_pipeline_prediction():
    predictor = HealthScreeningPredictor()
    
    # Dummy data ensuring all required fields are present and Aadhaar is omitted
    raw_data = {
        "gender": "Female",
        "age": 55,
        "heart_disease": 0,
        "smoking_history": "never",
        "bmi": 28.5,
        "BMI": 28.5,
        "blood_glucose_level": 110.0,
        "sysBP": 145.0,
        "diaBP": 85.0,
        "sex": 0,
        "currentSmoker": 0,
        "cigsPerDay": 0,
        "BPMeds": 0,
        "heartRate": 75.0,
        "glucose": 110.0
    }
    
    result = predictor.predict(raw_data, generate_shap=True)
    
    # 1. Hypertension rule applied
    assert result["hypertension_rule_result"] == 1
    
    # 2. Diabetes
    assert "predicted_class" in result["diabetes"]
    assert "model_probability" in result["diabetes"]
    assert "shap_explanations" in result["diabetes"]
    
    # 3. CVD
    assert "predicted_class" in result["cvd"]
    assert "model_probability" in result["cvd"]
    assert "shap_explanations" in result["cvd"]
    assert result["diabetes"]["risk_band"] in ("Low", "Medium", "High")
    assert result["cvd"]["risk_band"] in ("Low", "Medium", "High")
    assert 0.0 <= result["diabetes"]["model_probability"] <= 1.0
    assert 0.0 <= result["cvd"]["model_probability"] <= 1.0
    
    # Ensure Aadhaar is not in SHAP output or features
    for contrib in result["diabetes"]["shap_explanations"]:
        assert "Aadhaar" not in contrib["feature"]
    for contrib in result["cvd"]["shap_explanations"]:
        assert "Aadhaar" not in contrib["feature"]
