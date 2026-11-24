"""
test_api.py — Patient, Screening, Prediction, and Dashboard API Tests
======================================================================
All endpoints now require JWT authentication (added in Week 5).
These tests obtain valid tokens via the login endpoint and attach them as
Bearer headers.  They run against an in-memory SQLite database (see
conftest.py) so the development ``health_screening.db`` is never modified.

Tests for unauthorized access are kept where they are semantically meaningful
(e.g. confirming an unauthenticated request is rejected).
"""

import pytest


# ---------------------------------------------------------------------------
# Helper — create a patient and return its patient_id
# ---------------------------------------------------------------------------

def _create_patient(client, headers, name="Test Patient", age=45, gender="female"):
    """Create a patient and return the patient_id.  Raises on failure."""
    r = client.post(
        "/api/patients",
        json={"name": name, "age": age, "gender": gender},
        headers=headers,
    )
    assert r.status_code == 201, f"Failed to create patient: {r.text}"
    return r.json()["patient_id"]


# ---------------------------------------------------------------------------
# Patient CRUD
# ---------------------------------------------------------------------------

class TestPatientAPI:
    def test_create_patient_as_asha(self, client, asha_headers):
        """POST /api/patients — ASHA worker can create a patient."""
        r = client.post(
            "/api/patients",
            json={"name": "API Test User", "age": 45, "gender": "female"},
            headers=asha_headers,
        )
        assert r.status_code == 201
        body = r.json()
        assert "patient_id" in body
        assert body["name"] == "API Test User"

    def test_create_patient_unauthenticated(self, client):
        """POST /api/patients without a token must be rejected."""
        r = client.post(
            "/api/patients",
            json={"name": "Ghost", "age": 30, "gender": "male"},
        )
        assert r.status_code in (401, 403)

    def test_get_patient_as_asha(self, client, asha_headers):
        """GET /api/patients/{id} — ASHA worker can read a patient."""
        pid = _create_patient(client, asha_headers, name="Get Test Patient")
        r = client.get(f"/api/patients/{pid}", headers=asha_headers)
        assert r.status_code == 200
        assert r.json()["patient_id"] == pid

    def test_get_patient_as_supervisor(self, client, asha_headers, sup_headers):
        """GET /api/patients/{id} — Supervisor can also read a patient."""
        pid = _create_patient(client, asha_headers, name="Sup Read Patient")
        r = client.get(f"/api/patients/{pid}", headers=sup_headers)
        assert r.status_code == 200

    def test_get_nonexistent_patient_returns_404(self, client, asha_headers):
        """GET /api/patients/P-999999 — must return 404."""
        r = client.get("/api/patients/P-999999", headers=asha_headers)
        assert r.status_code == 404

    def test_get_patient_unauthenticated_returns_401(self, client, asha_headers):
        """GET /api/patients/{id} without a token must be rejected."""
        pid = _create_patient(client, asha_headers, name="No-auth read test")
        r = client.get(f"/api/patients/{pid}")
        assert r.status_code in (401, 403)


# ---------------------------------------------------------------------------
# Screening CRUD
# ---------------------------------------------------------------------------

class TestScreeningAPI:
    def test_create_adult_screening(self, client, asha_headers, screening_body):
        """POST /api/screenings — ASHA can create a screening for an adult."""
        pid = _create_patient(client, asha_headers, name="Adult Screening Patient")
        payload = {**screening_body, "patient_id": pid}

        r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert r.status_code == 201
        body = r.json()
        assert "screening_id" in body
        # Server must derive asha_user_id from the JWT, not from request body
        assert body["asha_user_id"] == "ASHA001"
        assert body["prediction_eligible"] is True  # age=45

    def test_create_under18_screening_not_prediction_eligible(
        self, client, asha_headers, screening_body
    ):
        """POST /api/screenings — under-18 patients must have prediction_eligible=False."""
        pid = _create_patient(client, asha_headers, name="Child Screening Patient", age=14)
        payload = {**screening_body, "patient_id": pid, "age": 15}

        r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert r.status_code == 201
        assert r.json()["prediction_eligible"] is False

    def test_get_screening(self, client, asha_headers, screening_body):
        """GET /api/screenings/{id} — any authenticated user can read a screening."""
        pid = _create_patient(client, asha_headers, name="Get Screening Patient")
        payload = {**screening_body, "patient_id": pid}
        create_r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert create_r.status_code == 201
        sid = create_r.json()["screening_id"]

        r = client.get(f"/api/screenings/{sid}", headers=asha_headers)
        assert r.status_code == 200
        assert r.json()["screening_id"] == sid

    def test_get_patient_history(self, client, asha_headers, screening_body):
        """GET /api/patients/{id}/history — returns patient with their screenings."""
        pid = _create_patient(client, asha_headers, name="History Patient")
        payload = {**screening_body, "patient_id": pid}
        client.post("/api/screenings", json=payload, headers=asha_headers)

        r = client.get(f"/api/patients/{pid}/history", headers=asha_headers)
        assert r.status_code == 200
        body = r.json()
        assert body["patient_id"] == pid
        assert len(body["screenings"]) >= 1

    def test_create_screening_invalid_smoking_history(
        self, client, asha_headers, screening_body
    ):
        """POST /api/screenings — invalid smoking_history must return 422."""
        pid = _create_patient(client, asha_headers, name="Validation Patient A")
        payload = {**screening_body, "patient_id": pid, "smoking_history": "unknown"}

        r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert r.status_code == 422

    def test_create_screening_missing_smoking_history(
        self, client, asha_headers, screening_body
    ):
        """POST /api/screenings — missing required smoking_history must return 422."""
        pid = _create_patient(client, asha_headers, name="Validation Patient B")
        payload = {k: v for k, v in screening_body.items() if k != "smoking_history"}
        payload["patient_id"] = pid

        r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert r.status_code == 422

    def test_supervisor_cannot_create_screening(
        self, client, asha_headers, sup_headers, screening_body
    ):
        """POST /api/screenings — Supervisor role must be denied (403)."""
        pid = _create_patient(client, asha_headers, name="RBAC Screening Patient")
        payload = {**screening_body, "patient_id": pid}

        r = client.post("/api/screenings", json=payload, headers=sup_headers)
        assert r.status_code == 403

    def test_create_screening_with_new_lifestyle_fields(
        self, client, asha_headers, screening_body
    ):
        """POST /api/screenings — stores tobacco and alcohol types and usage history."""
        pid = _create_patient(client, asha_headers, name="Lifestyle Patient")
        payload = {
            **screening_body,
            "patient_id": pid,
            "tobacco_type": "Gutka",
            "tobacco_usage_history": "current",
            "alcohol_type": "Whisky",
            "alcohol_usage_history": "former",
        }
        r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert r.status_code == 201
        data = r.json()
        assert data["tobacco_type"] == "Gutka"
        assert data["tobacco_usage_history"] == "current"
        assert data["alcohol_type"] == "Whisky"
        assert data["alcohol_usage_history"] == "former"
        # Verify backward compatibility fields are harmonized
        assert data["smoking_history"] == "current"
        assert data["alcohol_use"] == "former"

        # Verify retrieval via GET /api/screenings/{id}
        sid = data["screening_id"]
        get_r = client.get(f"/api/screenings/{sid}", headers=asha_headers)
        assert get_r.status_code == 200
        get_data = get_r.json()
        assert get_data["tobacco_type"] == "Gutka"
        assert get_data["tobacco_usage_history"] == "current"
        assert get_data["alcohol_type"] == "Whisky"
        assert get_data["alcohol_usage_history"] == "former"

    def test_create_screening_with_custom_other_lifestyle_types(
        self, client, asha_headers, screening_body
    ):
        """POST /api/screenings — stores custom other types for tobacco and alcohol."""
        pid = _create_patient(client, asha_headers, name="Custom Other Lifestyle Patient")
        payload = {
            **screening_body,
            "patient_id": pid,
            "tobacco_type": "Other",
            "tobacco_other_type": "Dokha",
            "tobacco_usage_history": "former",
            "alcohol_type": "Other",
            "alcohol_other_type": "Feni",
            "alcohol_usage_history": "current",
        }
        r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert r.status_code == 201
        data = r.json()
        assert data["tobacco_type"] == "Other"
        assert data["tobacco_other_type"] == "Dokha"
        assert data["alcohol_type"] == "Other"
        assert data["alcohol_other_type"] == "Feni"


# ---------------------------------------------------------------------------
# Prediction CRUD
# ---------------------------------------------------------------------------

class TestPredictionAPI:
    def test_create_prediction_and_verify_on_screening(
        self, client, asha_headers, screening_body
    ):
        """
        POST /api/predictions — create a prediction; then GET /api/screenings/{id}
        must include it in the predictions list.
        """
        pid = _create_patient(client, asha_headers, name="Prediction Patient")
        payload = {**screening_body, "patient_id": pid}
        s_r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert s_r.status_code == 201
        sid = s_r.json()["screening_id"]

        pred_payload = {
            "screening_id": sid,
            "disease": "diabetes",
            "risk_level": "Medium",
            "probability": 45.5,
            "contributing_factors": "age, bmi",
            "model_version": "v1",
        }
        r = client.post("/api/predictions", json=pred_payload, headers=asha_headers)
        assert r.status_code == 201

        # GET the screening and confirm the prediction is embedded
        r2 = client.get(f"/api/screenings/{sid}", headers=asha_headers)
        assert r2.status_code == 200
        predictions = r2.json()["predictions"]
        assert len(predictions) == 1
        assert predictions[0]["disease"] == "diabetes"
        assert predictions[0]["risk_level"] == "Medium"


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------

class TestDashboardAPI:
    def test_supervisor_can_access_dashboard(self, client, sup_headers):
        """GET /api/dashboard/overview — Supervisor role must receive 200."""
        r = client.get("/api/dashboard/overview", headers=sup_headers)
        assert r.status_code == 200
        body = r.json()
        # Verify expected keys are present
        assert "patients_screened" in body
        assert "high_screening_risk" in body
        assert "followups_pending" in body
        assert "pending_sync" in body
        assert "recent_screenings" in body

    def test_asha_cannot_access_dashboard(self, client, asha_headers):
        """GET /api/dashboard/overview — ASHA role must be denied (403)."""
        r = client.get("/api/dashboard/overview", headers=asha_headers)
        assert r.status_code == 403

    def test_unauthenticated_cannot_access_dashboard(self, client):
        """GET /api/dashboard/overview — no token must be rejected."""
        r = client.get("/api/dashboard/overview")
        assert r.status_code in (401, 403)
