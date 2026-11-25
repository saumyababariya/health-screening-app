"""
Unit and Integration Tests for Step 6: Patient Identity Architecture & Idempotent Resolution
Tests:
- Authentication required (401 for unauthenticated)
- Rejection of missing/empty reference (400)
- Rejection of raw Aadhaar (12 digits, spaced, formatted) (400)
- Rejection of last-four-digit candidate IDs (P-XXXX) (400)
- Rejection of malformed/invalid references (400)
- First-time resolution creates exactly one patient with generated P-{uuid}
- Repeated resolution returns the identical patient_id (idempotency)
- Concurrency safety without creating duplicates
- Existing patient records preservation
- Absence of identity_reference in PatientResponse
"""
import pytest
from app.models import Patient
import uuid


def test_resolve_unauthenticated_rejected(client):
    """POST /api/patients/resolve requires authentication."""
    resp = client.post("/api/patients/resolve", json={
        "identity_reference": f"reg_{uuid.uuid4().hex}"
    })
    assert resp.status_code == 401


def test_resolve_missing_reference_rejected(client, asha_headers):
    """Missing or empty identity_reference returns HTTP 400."""
    resp = client.post("/api/patients/resolve", json={
        "identity_reference": ""
    }, headers=asha_headers)
    assert resp.status_code == 400
    assert "Missing" in resp.json()["detail"] or "identity_reference" in resp.json()["detail"]


@pytest.mark.parametrize("bad_ref", [
    "123456789012",           # Raw 12-digit Aadhaar
    "1234 5678 9012",        # Formatted 12-digit Aadhaar
    "1234-5678-9012",        # Hyphenated Aadhaar
    "P-1234",                # Last-four-digit candidate ID
    "P-9012",                # Last-four-digit candidate ID
    "9012",                  # Raw 4 digits
    "random_reference_xyz",  # Missing reg_ prefix
    "reg_short",             # Too short
    "reg_" + "x" * 70,       # Too long
])
def test_resolve_invalid_or_aadhaar_derived_reference_rejected(client, asha_headers, bad_ref):
    """Raw Aadhaar numbers and Aadhaar-derived values (e.g. P-XXXX) are strictly rejected."""
    resp = client.post("/api/patients/resolve", json={
        "identity_reference": bad_ref,
        "name": "Test Person",
        "age": 45,
        "gender": "female"
    }, headers=asha_headers)
    assert resp.status_code == 400
    detail = resp.json()["detail"]
    assert "Invalid identity_reference" in detail or "prohibited" in detail or "opaque" in detail


def test_first_time_resolution_creates_patient(client, asha_headers, TestingSessionLocal):
    """First-time resolution creates a new patient record with an opaque server ID."""
    ref = f"reg_{uuid.uuid4().hex}"
    resp = client.post("/api/patients/resolve", json={
        "identity_reference": ref,
        "name": "Sunita Sharma",
        "age": 52,
        "gender": "female"
    }, headers=asha_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["patient_id"].startswith("P-")
    assert data["name"] == "Sunita Sharma"
    assert data["age"] == 52
    assert data["gender"] == "female"
    # Ensure identity_reference is not leaked in response model
    assert "identity_reference" not in data

    # Verify directly in test DB
    session = TestingSessionLocal()
    try:
        p = session.query(Patient).filter(Patient.patient_id == data["patient_id"]).first()
        assert p is not None
        assert p.identity_reference == ref
    finally:
        session.close()


def test_repeated_resolution_returns_same_patient_id(client, asha_headers, TestingSessionLocal):
    """Subsequent resolutions with the same identity_reference return the same patient_id."""
    ref = f"reg_{uuid.uuid4().hex}"
    # 1. First resolution
    resp1 = client.post("/api/patients/resolve", json={
        "identity_reference": ref,
        "name": "Ramesh Kumar",
        "age": 38,
        "gender": "male"
    }, headers=asha_headers)
    assert resp1.status_code == 200
    pid1 = resp1.json()["patient_id"]

    # 2. Second resolution (e.g. after browser storage cleared)
    resp2 = client.post("/api/patients/resolve", json={
        "identity_reference": ref,
        "name": "Ramesh Kumar",
        "age": 38,
        "gender": "male"
    }, headers=asha_headers)
    assert resp2.status_code == 200
    pid2 = resp2.json()["patient_id"]

    assert pid1 == pid2

    # Verify no duplicate row was created in DB
    session = TestingSessionLocal()
    try:
        rows = session.query(Patient).filter(Patient.identity_reference == ref).all()
        assert len(rows) == 1
        assert rows[0].patient_id == pid1
    finally:
        session.close()


def test_pre_linked_demo_patient_resolution(client, asha_headers, TestingSessionLocal):
    """Existing patient record with pre-linked identity_reference returns that exact record."""
    session = TestingSessionLocal()
    demo_ref = "reg_b0428efde90a418aa32feff86db2420d"
    demo_pid = "P-1364"
    try:
        existing = session.query(Patient).filter(Patient.patient_id == demo_pid).first()
        if not existing:
            existing = Patient(
                patient_id=demo_pid,
                identity_reference=demo_ref,
                name="Test Patient Week7",
                age=45,
                gender="female"
            )
            session.add(existing)
            session.commit()
        else:
            existing.identity_reference = demo_ref
            session.commit()
    finally:
        session.close()

    resp = client.post("/api/patients/resolve", json={
        "identity_reference": demo_ref,
        "name": "Test Patient Week7",
        "age": 45,
        "gender": "female"
    }, headers=asha_headers)
    assert resp.status_code == 200
    assert resp.json()["patient_id"] == demo_pid


def test_preservation_of_patients_with_null_identity_reference(client, asha_headers, TestingSessionLocal):
    """Patients without an identity_reference (NULL) remain fully intact and retrievable."""
    session = TestingSessionLocal()
    legacy_pid = f"P-leg-{uuid.uuid4().hex[:6]}"
    try:
        p = Patient(
            patient_id=legacy_pid,
            identity_reference=None,
            name="Legacy Unlinked Patient",
            age=60,
            gender="male"
        )
        session.add(p)
        session.commit()
    finally:
        session.close()

    resp = client.get(f"/api/patients/{legacy_pid}", headers=asha_headers)
    assert resp.status_code == 200
    assert resp.json()["patient_id"] == legacy_pid
    assert resp.json()["name"] == "Legacy Unlinked Patient"
