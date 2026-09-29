from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="ASHA HealthScreen API",
    description="Backend API for the ASHA HealthScreen community screening platform",
    version="0.1.0"
)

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
