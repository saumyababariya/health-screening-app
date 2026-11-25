"""
FastAPI Backend Application Entrypoint
Initializes FastAPI app, configures CORS for the frontend,
seeds demo users, and includes all routers (API routes + /predict).
"""
import os
import sys
from pathlib import Path

# Ensure backend directory is in sys.path so 'app' packages resolve regardless of working directory
_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.core import config

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db.database import engine, Base, SessionLocal
import app.models
from app.models import User
from app.api import api_router
from app.core import security
from app.routers.predict import router as predict_router
from app.routers.screening_predict import router as screening_predict_router

# Create all tables
Base.metadata.create_all(bind=engine)

def ensure_screening_columns():
    try:
        from sqlalchemy import text
        with engine.connect() as conn:
            result = conn.execute(text("PRAGMA table_info(screenings)"))
            existing_cols = {row[1] for row in result.fetchall()}
            new_columns = [
                ("tobacco_type", "VARCHAR"),
                ("tobacco_usage_history", "VARCHAR"),
                ("tobacco_other_type", "VARCHAR"),
                ("alcohol_type", "VARCHAR"),
                ("alcohol_usage_history", "VARCHAR"),
                ("alcohol_other_type", "VARCHAR"),
                ("client_transaction_id", "VARCHAR(64)"),
            ]
            for col_name, col_type in new_columns:
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE screenings ADD COLUMN {col_name} {col_type}"))
            # Ensure unique partial index on non-null client_transaction_id for idempotency
            conn.execute(text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_screenings_client_transaction_id "
                "ON screenings(client_transaction_id) WHERE client_transaction_id IS NOT NULL"
            ))
            conn.commit()
    except Exception as e:
        print(f"[DB Migration Note] Could not auto-alter columns: {e}")

ensure_screening_columns()

def ensure_patient_columns():
    try:
        from sqlalchemy import text
        with engine.connect() as conn:
            result = conn.execute(text("PRAGMA table_info(patients)"))
            existing_cols = {row[1] for row in result.fetchall()}
            if "identity_reference" not in existing_cols:
                conn.execute(text("ALTER TABLE patients ADD COLUMN identity_reference VARCHAR(64)"))
            # Ensure unique partial index for non-null identity_reference
            conn.execute(text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_patients_identity_reference "
                "ON patients(identity_reference) WHERE identity_reference IS NOT NULL"
            ))
            # Reconcile existing unambiguous demo patient P-1364 if not already linked
            conn.execute(text(
                "UPDATE patients SET identity_reference = 'reg_b0428efde90a418aa32feff86db2420d' "
                "WHERE patient_id = 'P-1364' AND identity_reference IS NULL"
            ))
            conn.commit()
    except Exception as e:
        print(f"[DB Migration Note] Could not auto-alter patient columns: {e}")

ensure_patient_columns()


def seed_demo_users_enabled() -> bool:
    """SEED_DEMO_USERS=true/false wins; unset defaults to true only in development-like environments."""
    flag = os.getenv("SEED_DEMO_USERS")
    if flag is not None and flag.strip():
        return flag.strip().lower() in {"1", "true", "yes", "on"}
    env = (os.getenv("ENVIRONMENT") or os.getenv("APP_ENV") or "").strip().lower()
    return env in security.DEV_ENVIRONMENTS


def seed_users():
    db = SessionLocal()
    try:
        if not db.query(User).filter(User.username == "asha001").first():
            asha = User(
                user_id="ASHA001",
                username="asha001",
                name="Demo ASHA Worker",
                password_hash=security.get_password_hash("asha123"),
                role="ASHA",
            )
            db.add(asha)

        if not db.query(User).filter(User.username == "supervisor001").first():
            sup = User(
                user_id="SUP001",
                username="supervisor001",
                name="Demo Supervisor",
                password_hash=security.get_password_hash("supervisor123"),
                role="SUPERVISOR",
            )
            db.add(sup)

        db.commit()
    except Exception:
        import traceback
        traceback.print_exc()
        db.rollback()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Validate critical security configuration before serving requests
    security.validate_jwt_secret()
    # Seed initial demo users if not present (development only unless SEED_DEMO_USERS=true)
    if seed_demo_users_enabled():
        seed_users()
    yield


app = FastAPI(
    title="ASHA HealthScreen API",
    description="Backend API for the ASHA HealthScreen community screening platform (Hypertension, Diabetes, CVD risk screening)",
    version="1.0.0",
    lifespan=lifespan,
)

# ---------------------------------------------------------------------------
# CORS -- must be registered BEFORE include_router so it wraps all requests.
# Specify allowed origins explicitly; wildcard origins are incompatible with
# allow_credentials=True and would be silently rejected by modern browsers.
# Supports both CORS_ALLOWED_ORIGINS and ALLOWED_ORIGINS env variables.
# ---------------------------------------------------------------------------
_raw_origins = []
for _var in ("CORS_ALLOWED_ORIGINS", "ALLOWED_ORIGINS"):
    _val = os.getenv(_var)
    if _val:
        _raw_origins.extend([o.strip() for o in _val.split(",") if o.strip()])

if _raw_origins:
    ALLOWED_ORIGINS = list(dict.fromkeys(_raw_origins))
else:
    ALLOWED_ORIGINS = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)


# Include routers
app.include_router(api_router)
app.include_router(predict_router)
app.include_router(screening_predict_router, prefix="/api")


@app.get("/", tags=["meta"])
def root():
    return {"message": "ASHA HealthScreen API is running"}


@app.get("/health", tags=["meta"])
def health_check():
    """
    Application-level health check.
    Returns HTTP 200 when the FastAPI process is running.
    Does NOT verify database connectivity -- use a dedicated DB probe for that.
    """
    return {
        "status": "ok",
        "service": "asha-healthscreen-api",
    }
