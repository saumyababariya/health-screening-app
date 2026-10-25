import os
from dotenv import load_dotenv

# Load .env file from the backend directory (no-op if file is absent)
load_dotenv()

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.db.database import engine, Base, SessionLocal
import app.models
from app.models import User
from app.api import api_router
from app.core import security

# Create all tables
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="ASHA HealthScreen API",
    description="Backend API for the ASHA HealthScreen community screening platform",
    version="0.1.0"
)

# ---------------------------------------------------------------------------
# CORS — must be registered BEFORE include_router so it wraps all requests.
# Specify allowed origins explicitly; wildcard origins are incompatible with
# allow_credentials=True and would be silently rejected by modern browsers.
# ---------------------------------------------------------------------------
_raw_origins = os.getenv(
    "CORS_ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
)
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)

app.include_router(api_router)


@app.on_event("startup")
def seed_users():
    db = SessionLocal()
    try:
        if not db.query(User).filter(User.username == "asha001").first():
            asha = User(
                user_id="ASHA001",
                username="asha001",
                name="Demo ASHA Worker",
                password_hash=security.get_password_hash("asha123"),
                role="ASHA"
            )
            db.add(asha)

        if not db.query(User).filter(User.username == "supervisor001").first():
            sup = User(
                user_id="SUP001",
                username="supervisor001",
                name="Demo Supervisor",
                password_hash=security.get_password_hash("supervisor123"),
                role="SUPERVISOR"
            )
            db.add(sup)

        db.commit()
    except Exception:
        import traceback
        traceback.print_exc()
        db.rollback()
    finally:
        db.close()


@app.get("/", tags=["meta"])
def root():
    return {"message": "ASHA HealthScreen API is running"}


@app.get("/health", tags=["meta"])
def health_check():
    """
    Application-level health check.
    Returns HTTP 200 when the FastAPI process is running.
    Does NOT verify database connectivity — use a dedicated DB probe for that.
    """
    return {
        "status": "ok",
        "service": "asha-healthscreen-api",
    }
