"""
FastAPI Backend Application Entrypoint
Initializes FastAPI app, configures CORS for the frontend,
seeds demo users, and includes all routers (API routes + /predict).
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db.database import engine, Base, SessionLocal
import app.models
from app.models import User
from app.api import api_router
from app.core import security
from app.routers.predict import router as predict_router
from app.routers.screening_predict import router as screening_predict_router
from app.routers.screening_explanation import router as screening_explanation_router

# Create all tables
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="ASHA HealthScreen API",
    description="Backend API for the ASHA HealthScreen community screening platform (Hypertension, Diabetes, CVD risk screening)",
    version="1.0.0",
)

# CORS for the frontend dev server
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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


# Include routers
app.include_router(api_router)
app.include_router(predict_router)
app.include_router(screening_predict_router, prefix="/api")
app.include_router(screening_explanation_router, prefix="/api")


@app.get("/")
def read_root():
    return {
        "status": "healthy",
        "service": "ASHA HealthScreen API",
        "message": "ASHA HealthScreen API is running",
    }


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "asha-healthscreen-api",
    }