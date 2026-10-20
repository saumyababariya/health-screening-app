"""
test_auth.py — JWT Authentication and RBAC Tests
=================================================
Tests login, token validation, role-based access control, tampered tokens,
and inactive user handling.

Runs against the shared in-memory test database (see conftest.py) so the
development ``health_screening.db`` is never touched.  The two demo users
(asha001 / supervisor001) are seeded automatically by the ``_seed_users``
fixture before this module runs.
"""

import pytest
from app.db.database import SessionLocal as _ProdSessionLocal
from app.models import User


# ---------------------------------------------------------------------------
# 1–3: Login scenarios
# ---------------------------------------------------------------------------

class TestLogin:
    def test_asha_login_succeeds(self, client):
        """Valid ASHA credentials must return 200 with a token and correct role."""
        r = client.post(
            "/api/auth/login",
            json={"username": "asha001", "password": "asha123"},
        )
        assert r.status_code == 200, f"ASHA login failed: {r.text}"
        body = r.json()
        assert "access_token" in body
        assert body["token_type"] == "bearer"
        assert body["user"]["role"] == "ASHA"

    def test_supervisor_login_succeeds(self, client):
        """Valid Supervisor credentials must return 200 with a token and correct role."""
        r = client.post(
            "/api/auth/login",
            json={"username": "supervisor001", "password": "supervisor123"},
        )
        assert r.status_code == 200
        body = r.json()
        assert "access_token" in body
        assert body["user"]["role"] == "SUPERVISOR"

    def test_wrong_password_returns_401(self, client):
        """Wrong password must return 401."""
        r = client.post(
            "/api/auth/login",
            json={"username": "asha001", "password": "wrongpassword"},
        )
        assert r.status_code == 401

    def test_nonexistent_user_returns_401(self, client):
        """Login for a user that doesn't exist must return 401."""
        r = client.post(
            "/api/auth/login",
            json={"username": "nobody", "password": "whatever"},
        )
        assert r.status_code == 401


# ---------------------------------------------------------------------------
# 4: No-token access
# ---------------------------------------------------------------------------

class TestNoToken:
    def test_missing_token_on_patient_endpoint(self, client):
        """POST /api/patients without Authorization header must return 401 or 403."""
        r = client.post(
            "/api/patients",
            json={"name": "No Auth User", "age": 30, "gender": "male"},
        )
        assert r.status_code in (401, 403)


# ---------------------------------------------------------------------------
# 5–6: ASHA role — screening permissions
# ---------------------------------------------------------------------------

class TestASHAScreeningPermissions:
    def test_asha_can_create_screening(self, client, asha_headers, screening_body):
        """POST /api/screenings with ASHA token must succeed and stamp asha_user_id."""
        # Create a patient first
        p_r = client.post(
            "/api/patients",
            json={"name": "RBAC Screen Patient", "age": 30, "gender": "male"},
            headers=asha_headers,
        )
        assert p_r.status_code == 201
        pid = p_r.json()["patient_id"]

        payload = {**screening_body, "patient_id": pid}
        r = client.post("/api/screenings", json=payload, headers=asha_headers)
        assert r.status_code == 201
        assert r.json()["asha_user_id"] == "ASHA001"

    def test_supervisor_cannot_create_screening(
        self, client, asha_headers, sup_headers, screening_body
    ):
        """POST /api/screenings with SUPERVISOR token must return 403."""
        p_r = client.post(
            "/api/patients",
            json={"name": "Sup Screening Denied Patient", "age": 30, "gender": "female"},
            headers=asha_headers,
        )
        assert p_r.status_code == 201
        pid = p_r.json()["patient_id"]

        payload = {**screening_body, "patient_id": pid}
        r = client.post("/api/screenings", json=payload, headers=sup_headers)
        assert r.status_code == 403


# ---------------------------------------------------------------------------
# 7–8: Dashboard role guard
# ---------------------------------------------------------------------------

class TestDashboardRBAC:
    def test_supervisor_can_view_dashboard(self, client, sup_headers):
        """GET /api/dashboard/overview with SUPERVISOR token must return 200."""
        r = client.get("/api/dashboard/overview", headers=sup_headers)
        assert r.status_code == 200

    def test_asha_cannot_view_dashboard(self, client, asha_headers):
        """GET /api/dashboard/overview with ASHA token must return 403."""
        r = client.get("/api/dashboard/overview", headers=asha_headers)
        assert r.status_code == 403


# ---------------------------------------------------------------------------
# 9–10: Read access — both roles can read patients
# ---------------------------------------------------------------------------

class TestPatientReadAccess:
    @pytest.fixture(autouse=True)
    def shared_patient(self, client, asha_headers):
        """Create one patient that both read-access tests below can use."""
        r = client.post(
            "/api/patients",
            json={"name": "Read Access Patient", "age": 25, "gender": "male"},
            headers=asha_headers,
        )
        assert r.status_code == 201
        self.pid = r.json()["patient_id"]

    def test_asha_can_read_patient(self, client, asha_headers):
        r = client.get(f"/api/patients/{self.pid}", headers=asha_headers)
        assert r.status_code == 200

    def test_supervisor_can_read_patient(self, client, sup_headers):
        r = client.get(f"/api/patients/{self.pid}", headers=sup_headers)
        assert r.status_code == 200


# ---------------------------------------------------------------------------
# 11: Tampered JWT
# ---------------------------------------------------------------------------

class TestTokenIntegrity:
    def test_tampered_jwt_returns_401(self, client, asha_headers, asha_token):
        """A JWT with extra characters appended must be rejected with 401."""
        bad_headers = {"Authorization": f"Bearer {asha_token}xyz"}
        r = client.get("/api/patients/P-0000", headers=bad_headers)
        assert r.status_code == 401

    def test_malformed_bearer_returns_401(self, client):
        """A completely fake token must be rejected with 401."""
        r = client.get(
            "/api/patients/P-0000",
            headers={"Authorization": "Bearer not.a.real.token"},
        )
        assert r.status_code == 401


# ---------------------------------------------------------------------------
# 12: Inactive user
# ---------------------------------------------------------------------------

class TestInactiveUser:
    def test_inactive_user_is_rejected(self, client, asha_headers, TestingSessionLocal):
        """
        An authenticated request from a deactivated user must return 403.
        The user is reactivated after the test so subsequent tests are not affected.
        """
        db = TestingSessionLocal()
        try:
            asha = db.query(User).filter(User.username == "asha001").first()
            asha.is_active = False
            db.commit()

            r = client.get("/api/patients/P-0000", headers=asha_headers)
            assert r.status_code == 403

        finally:
            # Always restore so other tests can still use asha_headers
            asha.is_active = True
            db.commit()
            db.close()
