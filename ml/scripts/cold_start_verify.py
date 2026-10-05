"""
Cold-Start Verification Script (Week 5 — Task 4)
Verifies that the production artifacts are self-contained and the pipeline works.
"""
import os
import sys
import json

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
from backend.app.ml.predictor import HealthScreeningPredictor

def main():
    print("Initializing Predictor...")
    predictor = HealthScreeningPredictor()
    
    print("Loading Artifacts...")
    predictor.load_artifacts()
    
    print("Artifacts loaded successfully!")
    print(f"Diabetes Model: {predictor.diabetes_artifact['model_name']}")
    print(f"CVD Model: {predictor.cvd_artifact['model_name']}")
    
    raw_data = {
        "gender": "Male",
        "age": 60,
        "heart_disease": 0,
        "smoking_history": "former",
        "bmi": 30.0,
        "BMI": 30.0,
        "blood_glucose_level": 150.0,
        "sysBP": 150.0,
        "diaBP": 85.0,
        "sex": 1,
        "currentSmoker": 0,
        "cigsPerDay": 0,
        "BPMeds": 1,
        "heartRate": 80.0,
        "glucose": 150.0
    }
    
    print("\nRunning Prediction...")
    result = predictor.predict(raw_data, generate_shap=True)
    
    print("\nPrediction Output:")
    print(json.dumps(result, indent=2))
    
    print("\nCold-Start Verification Complete!")

if __name__ == "__main__":
    main()
