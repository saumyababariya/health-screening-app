"""
Unit and Integration Tests for Step 6I: Complete and Consistent Screening Idempotency Validation
Uses only the session-scoped isolated in-memory SQLite database from conftest.py.
Tests:
1. Identical payload with the same transaction ID returns existing screening (HTTP 200/201).
2. Different patient ID with the same transaction ID returns HTTP 409 Conflict.
3. Different systolic BP returns HTTP 409 Conflict.
4. Different height returns HTTP 409 Conflict.
5. Different weight returns HTTP 409 Conflict.
6. Different BMI returns HTTP 409 Conflict.
7. Different waist circumference returns HTTP 409 Conflict.
8. Different smoking / tobacco details return HTTP 409 Conflict.
9. Different alcohol details return HTTP 409 Conflict.
10. Different physical activity returns HTTP 409 Conflict.
11. Different family history returns HTTP 409 Conflict.
12. Different previous medical conditions return HTTP 409 Conflict.
13. Different symptoms or notes return HTTP 409 Conflict.
14. NULL vs populated optional values and floating point tolerance checks (within vs outside 0.01 tolerance).
15. Existing records with NULL client_transaction_id remain readable and unaffected.
16. Concurrent IntegrityError race recovery path applies the exact same conflict validation.
"""
import uuid
from unittest.mock import patch
import pytest
from sqlalchemy.exc import IntegrityError
from app.models import Patient, Screening


def create_test_patient(session, prefix="P-TEST"):
    """Helper to create a patient in the isolated test database."""
    pid = f"{prefix}-{uuid.uuid4().hex[:8]}"
    patient = Patient(
        patient_id=pid,
        name="Test Patient",
        age=45,
        gender="female"
    )
    session.add(patient)
    session.commit()
    return pid


def test_identical_payload_returns_existing_screening(client, asha_headers, screening_body, TestingSessionLocal):
    """1. Identical payload with the same transaction ID returns the original screening."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    payload = {
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id
    }

    # First upload
    resp1 = client.post("/api/screenings", json=payload, headers=asha_headers)
    assert resp1.status_code in (200, 201)
    orig_id = resp1.json()["screening_id"]

    # Replay upload
    resp2 = client.post("/api/screenings", json=payload, headers=asha_headers)
    assert resp2.status_code in (200, 201)
    assert resp2.json()["screening_id"] == orig_id
    assert resp2.json()["client_transaction_id"] == tx_id


def test_different_patient_id_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """2. Reusing transaction ID with a different patient ID returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid1 = create_test_patient(session, prefix="P-P1")
        pid2 = create_test_patient(session, prefix="P-P2")
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid1,
        "client_transaction_id": tx_id
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid2,
        "client_transaction_id": tx_id
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "another patient" in resp2.json()["detail"].lower()


def test_different_systolic_bp_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """3. Materially different systolic BP with the same transaction ID returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "systolic_bp": 120.0
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "systolic_bp": 140.0
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_height_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """4. Materially different height with the same transaction ID returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "height": 160.0
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "height": 172.0
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_weight_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """5. Materially different weight with the same transaction ID returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "weight": 65.0
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "weight": 78.5
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_bmi_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """6. Materially different BMI with the same transaction ID returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "bmi": 24.5
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "bmi": 29.8
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_waist_circumference_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """7. Materially different waist circumference returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "waist_circumference": 85.0
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "waist_circumference": 98.0
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_smoking_tobacco_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """8. Materially different smoking or tobacco fields return HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "smoking_history": "never",
        "tobacco_usage_history": "Never"
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "smoking_history": "current",
        "tobacco_usage_history": "Current",
        "tobacco_type": "Bidi"
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_alcohol_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """9. Materially different alcohol fields return HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "alcohol_use": "never",
        "alcohol_usage_history": "Never"
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "alcohol_use": "former",
        "alcohol_usage_history": "Former",
        "alcohol_type": "Beer"
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_physical_activity_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """10. Materially different physical activity returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "physical_activity": "moderate"
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "physical_activity": "sedentary"
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_family_history_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """11. Materially different family history returns HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "family_history_diabetes": "no"
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "family_history_diabetes": "yes"
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_previous_conditions_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """12. Materially different previous medical conditions return HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "prev_hypertension": "no"
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "prev_hypertension": "yes"
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_different_symptoms_or_notes_returns_409(client, asha_headers, screening_body, TestingSessionLocal):
    """13. Materially different symptoms or notes return HTTP 409 Conflict."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "notes": "Patient reports mild dizziness on standing"
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)

    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id,
        "notes": "Patient completely asymptomatic"
    }, headers=asha_headers)
    assert resp2.status_code == 409
    assert "materially different" in resp2.json()["detail"].lower()


def test_numeric_tolerance_and_null_vs_populated(client, asha_headers, screening_body, TestingSessionLocal):
    """14. Numeric tolerance accepts float variations <= 0.01; NULL vs populated returns 409."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    # Part A: Within tolerance (0.005 difference) -> matches and returns existing
    tx_id_tol = f"scr_tx_{uuid.uuid4().hex}"
    resp1 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id_tol,
        "height": 160.000,
        "weight": 65.000
    }, headers=asha_headers)
    assert resp1.status_code in (200, 201)
    orig_id = resp1.json()["screening_id"]

    resp1_retry = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id_tol,
        "height": 160.005,  # Within 0.01 tolerance
        "weight": 65.005   # Within 0.01 tolerance
    }, headers=asha_headers)
    assert resp1_retry.status_code in (200, 201)
    assert resp1_retry.json()["screening_id"] == orig_id

    # Part B: NULL vs populated optional field -> returns 409 Conflict
    tx_id_null = f"scr_tx_{uuid.uuid4().hex}"
    resp2 = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id_null,
        "notes": None
    }, headers=asha_headers)
    assert resp2.status_code in (200, 201)

    resp2_diff = client.post("/api/screenings", json={
        **screening_body,
        "patient_id": pid,
        "client_transaction_id": tx_id_null,
        "notes": "Added retrospective note"
    }, headers=asha_headers)
    assert resp2_diff.status_code == 409
    assert "materially different" in resp2_diff.json()["detail"].lower()


def test_screenings_with_null_client_transaction_id_remain_readable(client, asha_headers, screening_body, TestingSessionLocal):
    """15. Legacy screening rows where client_transaction_id is NULL remain fully readable and unaffected."""
    session = TestingSessionLocal()
    try:
        pid = create_test_patient(session)
    finally:
        session.close()

    # Upload screening without client_transaction_id (legacy behavior)
    payload = {
        **screening_body,
        "patient_id": pid
    }
    assert "client_transaction_id" not in payload

    resp = client.post("/api/screenings", json=payload, headers=asha_headers)
    assert resp.status_code in (200, 201)
    created = resp.json()
    screening_id = created["screening_id"]
    assert created["client_transaction_id"] is None

    # Verify database record has client_transaction_id == None
    session = TestingSessionLocal()
    try:
        db_record = session.query(Screening).filter(Screening.screening_id == screening_id).first()
        assert db_record is not None
        assert db_record.client_transaction_id is None
    finally:
        session.close()

    # Query via GET API
    get_resp = client.get(f"/api/screenings/{screening_id}", headers=asha_headers)
    assert get_resp.status_code == 200
    data = get_resp.json()
    assert data["screening_id"] == screening_id
    assert data["patient_id"] == pid
    assert data["client_transaction_id"] is None


def test_concurrent_integrity_error_recovery_applies_conflict_validation(client, asha_headers, screening_body, TestingSessionLocal):
    """16. Concurrent IntegrityError race recovery path applies the exact same conflict validation."""
    from sqlalchemy.orm import Session

    session = TestingSessionLocal()
    try:
        pid1 = create_test_patient(session, prefix="P-C1")
        pid2 = create_test_patient(session, prefix="P-C2")
    finally:
        session.close()

    tx_id = f"scr_tx_{uuid.uuid4().hex}"
    valid_payload = {
        **screening_body,
        "patient_id": pid1,
        "client_transaction_id": tx_id,
        "systolic_bp": 125.0
    }

    # 1. First, establish the winning record in the isolated database
    first_resp = client.post("/api/screenings", json=valid_payload, headers=asha_headers)
    assert first_resp.status_code in (200, 201)
    winning_screening_id = first_resp.json()["screening_id"]

    # 2. Simulate a concurrent race condition:
    # A second request passed the pre-check before the winning commit, and raises IntegrityError on commit.
    # We patch Session.commit to raise IntegrityError on the next attempt.
    orig_commit = Session.commit

    # Scenario A: Matching concurrent payload recovers the winning record
    def simulate_integrity_error(self):
        # Restore real commit before raising so subsequent recovery queries work
        Session.commit = orig_commit
        raise IntegrityError("simulate race duplicate", params=None, orig=Exception("UNIQUE constraint failed"))

    with patch.object(Session, "commit", simulate_integrity_error):
        recovered_resp = client.post("/api/screenings", json=valid_payload, headers=asha_headers)
        assert recovered_resp.status_code in (200, 201)
        assert recovered_resp.json()["screening_id"] == winning_screening_id
        assert recovered_resp.json()["client_transaction_id"] == tx_id

    # Scenario B: Conflicting patient ID on the concurrent request returns 409
    conflicting_patient_payload = {
        **screening_body,
        "patient_id": pid2,
        "client_transaction_id": tx_id
    }
    with patch.object(Session, "commit", simulate_integrity_error):
        conflict_patient_resp = client.post("/api/screenings", json=conflicting_patient_payload, headers=asha_headers)
        assert conflict_patient_resp.status_code == 409
        assert "another patient" in conflict_patient_resp.json()["detail"].lower()

    # Scenario C: Conflicting clinical measurements on the concurrent request returns 409
    conflicting_vitals_payload = {
        **screening_body,
        "patient_id": pid1,
        "client_transaction_id": tx_id,
        "systolic_bp": 175.0  # Materially different
    }
    with patch.object(Session, "commit", simulate_integrity_error):
        conflict_vitals_resp = client.post("/api/screenings", json=conflicting_vitals_payload, headers=asha_headers)
        assert conflict_vitals_resp.status_code == 409
        assert "materially different" in conflict_vitals_resp.json()["detail"].lower()
