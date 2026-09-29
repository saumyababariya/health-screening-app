from fastapi import APIRouter
from app.api import patients, screenings, predictions, dashboard, auth

api_router = APIRouter(prefix="/api")

api_router.include_router(patients.router)
api_router.include_router(screenings.router)
api_router.include_router(predictions.router)
api_router.include_router(dashboard.router)
api_router.include_router(auth.router)
