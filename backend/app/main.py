"""
FastAPI Backend Application Entrypoint (Week 6 — Task 2)
Initializes FastAPI app, configures CORS for http://localhost:5173, and includes the /predict router.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.routers.predict import router as predict_router

app = FastAPI(
    title="ASHA Health Screening API",
    description="Backend API for NCD Risk Screening (Hypertension, Diabetes, CVD)",
    version="1.0.0",
)

# Configure CORS strictly for http://localhost:5173
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include Routers
app.include_router(predict_router)

@app.get("/")
def read_root():
    return {"status": "healthy", "service": "ASHA Health Screening API"}
