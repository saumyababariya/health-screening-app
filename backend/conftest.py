"""
conftest.py — Shared test fixtures
===================================
All test modules (test_api.py, test_auth.py, test_health_cors.py) import
their fixtures from here automatically via pytest's plugin system.

Isolation strategy
------------------
We override FastAPI's ``get_db`` dependency with a session-scoped in-memory
SQLite database.  Every pytest session gets a *fresh* database that is
created, seeded, and thrown away — the development ``health_screening.db``
file is never touched.

Available fixtures
------------------
``client``          — plain TestClient (no auth headers)
``asha_headers``    — {"Authorization": "Bearer <asha-token>"}
``sup_headers``     — {"Authorization": "Bearer <supervisor-token>"}
``asha_token``      — raw JWT string for the ASHA demo user
``sup_token``       — raw JWT string for the Supervisor demo user
``screening_body``  — reusable valid ScreeningCreate payload (no patient_id)
"""

import os

# Explicit configuration path for automated testing
os.environ.setdefault("ENVIRONMENT", "test")

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from fastapi.testclient import TestClient

# Import Base and models so all tables are registered before create_all()
from app.db.database import Base, get_db
from app import models  # noqa: F401  — registers all ORM models on Base.metadata
from app.main import app
from app.models import User
from app.core import security


# ---------------------------------------------------------------------------
# In-memory database — session-scoped so all tests share one seeded DB
# ---------------------------------------------------------------------------

@pytest.fixture(scope="session")
def test_engine():
    """One in-memory SQLite engine for the whole test session."""
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    yield engine
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture(scope="session")
def TestingSessionLocal(test_engine):
    return sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture(scope="session")
def _seed_users(TestingSessionLocal):
    """Insert the two demo users once for the whole session."""
    db = TestingSessionLocal()
    try:
        if not db.query(User).filter(User.username == "asha001").first():
            db.add(User(
                user_id="ASHA001",
                username="asha001",
                name="Demo ASHA Worker",
                password_hash=security.get_password_hash("asha123"),
                role="ASHA",
            ))
        if not db.query(User).filter(User.username == "supervisor001").first():
            db.add(User(
                user_id="SUP001",
                username="supervisor001",
                name="Demo Supervisor",
                password_hash=security.get_password_hash("supervisor123"),
                role="SUPERVISOR",
            ))
        db.commit()
    finally:
        db.close()


@pytest.fixture(scope="session")
def client(TestingSessionLocal, _seed_users):
    """
    A session-scoped TestClient whose ``get_db`` dependency is overridden
    to use the in-memory test database.
    """
    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def _ensure_session_db_override(TestingSessionLocal):
    """Ensures get_db dependency override is restored if a module pops it during teardown."""
    if get_db not in app.dependency_overrides:
        def override_get_db():
            db = TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()
        app.dependency_overrides[get_db] = override_get_db
    yield


# ---------------------------------------------------------------------------
# Auth tokens — obtained once via the login endpoint against the test DB
# ---------------------------------------------------------------------------

@pytest.fixture(scope="session")
def asha_token(client):
    r = client.post(
        "/api/auth/login",
        json={"username": "asha001", "password": "asha123"},
    )
    assert r.status_code == 200, f"ASHA login failed in fixture: {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def sup_token(client):
    r = client.post(
        "/api/auth/login",
        json={"username": "supervisor001", "password": "supervisor123"},
    )
    assert r.status_code == 200, f"Supervisor login failed in fixture: {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="session")
def asha_headers(asha_token):
    return {"Authorization": f"Bearer {asha_token}"}


@pytest.fixture(scope="session")
def sup_headers(sup_token):
    return {"Authorization": f"Bearer {sup_token}"}


# ---------------------------------------------------------------------------
# Reusable payload — a complete, valid ScreeningCreate body (no patient_id)
# ---------------------------------------------------------------------------

@pytest.fixture(scope="session")
def screening_body():
    """
    Returns a dict with all required ScreeningCreate fields **except**
    ``patient_id``.  Tests should copy this and inject the patient_id they
    created for that specific test.
    """
    return {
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
        "on_bp_medication": "yes",
    }
