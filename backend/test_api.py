from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_api():
    print("Testing API...")
    
    # 1. Create Patient
    r = client.post("/api/patients", json={"name": "Test User", "age": 45, "gender": "female"})
    assert r.status_code == 201
    pid = r.json()["patient_id"]
    print("TEST 1: Create Patient - Passed", pid)
    
    # 2. Get Patient
    r = client.get(f"/api/patients/{pid}")
    assert r.status_code == 200
    print("TEST 2: Get Patient - Passed")
    
    # 3. Create Screening (Adult)
    s_data = {
        "patient_id": pid,
        "asha_user_id": "ASHA001",
        "age": 45,
        "gender": "female",
        "smoking_history": "no_info",
        "alcohol_use": "never",
        "physical_activity": "moderate",
        "waist_circumference": 85.0,
        "systolic_bp": 120.0,
        "diastolic_bp": 80.0,
        "blood_glucose": 90.0,
        "height": 160.0,
        "weight": 65.0,
        "bmi": 25.4,
        "family_history_diabetes": "no",
        "family_history_hypertension": "no",
        "family_history_heart_disease": "no",
        "prev_diabetes": "no",
        "prev_hypertension": "no",
        "prev_cvd": "no",
        "on_bp_medication": "yes"
    }
    r = client.post("/api/screenings", json=s_data)
    assert r.status_code == 201
    sid = r.json()["screening_id"]
    print("TEST 3: Create Screening - Passed", sid)
    
    # 4. Get Screening
    r = client.get(f"/api/screenings/{sid}")
    assert r.status_code == 200
    print("TEST 4: Get Screening - Passed")
    
    # 5. Get Patient History
    r = client.get(f"/api/patients/{pid}/history")
    assert r.status_code == 200
    print("TEST 5: Get Patient History - Passed")
    
    # 6. Create Prediction
    p_data = {
        "screening_id": sid,
        "disease": "diabetes",
        "risk_level": "Medium",
        "probability": 45.5,
        "contributing_factors": "age, bmi",
        "model_version": "v1"
    }
    r = client.post("/api/predictions", json=p_data)
    assert r.status_code == 201
    print("TEST 6: Create Prediction - Passed")
    
    # 7. Get Screening with Prediction
    r = client.get(f"/api/screenings/{sid}")
    assert r.status_code == 200
    assert len(r.json()["predictions"]) == 1
    print("TEST 7: Get Screening includes Prediction - Passed")
    
    # 8. Create Under 18 screening
    s_data_child = s_data.copy()
    s_data_child["age"] = 15
    r = client.post("/api/screenings", json=s_data_child)
    assert r.status_code == 201
    assert r.json()["prediction_eligible"] == False
    print("TEST 8: Create Under 18 Screening - Passed")
    
    # 9. Dashboard Overview
    r = client.get("/api/dashboard/overview")
    assert r.status_code == 200
    print("TEST 9: Dashboard Overview - Passed", r.json())
    
    # 10. Invalid smoking_history
    s_data_invalid = s_data.copy()
    s_data_invalid["smoking_history"] = "unknown"
    r = client.post("/api/screenings", json=s_data_invalid)
    assert r.status_code == 422
    print("TEST 10: Invalid smoking_history - Passed")
    
    # 11. Missing smoking_history
    s_data_missing = s_data.copy()
    del s_data_missing["smoking_history"]
    r = client.post("/api/screenings", json=s_data_missing)
    assert r.status_code == 422
    print("TEST 11: Missing smoking_history - Passed")
    
    # 12. Nonexistent patient
    r = client.get("/api/patients/P-999999")
    assert r.status_code == 404
    print("TEST 12: Nonexistent patient - Passed")

if __name__ == "__main__":
    test_api()
