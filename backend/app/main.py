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
    except Exception as e:
        import traceback
        traceback.print_exc()
        db.rollback()
    finally:
        db.close()

app.include_router(api_router)

# Optional CORS configuration for development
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

@app.get("/")
def root():
    return {
        "message": "ASHA HealthScreen API is running"
    }

@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "asha-healthscreen-api"
    }
