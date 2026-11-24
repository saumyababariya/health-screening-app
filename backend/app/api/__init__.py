from fastapi import APIRouter
from app.api import patients, screenings, predictions, dashboard, auth, attachments, extraction

api_router = APIRouter(prefix="/api")

api_router.include_router(patients.router)
api_router.include_router(screenings.router)
api_router.include_router(predictions.router)
api_router.include_router(dashboard.router)
api_router.include_router(auth.router)
api_router.include_router(attachments.router)
api_router.include_router(extraction.router)
