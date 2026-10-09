# ASHA HealthScreen Backend

Backend API for the ASHA HealthScreen community screening application.

## Technology

- Python
- FastAPI
- Uvicorn

## Development Setup

Create virtual environment:

python -m venv .venv

Activate on Windows:

.venv\Scripts\activate

Install dependencies:

pip install -r requirements.txt

Run server:

uvicorn app.main:app --reload

API:

http://127.0.0.1:8000

Swagger:

http://127.0.0.1:8000/docs

Health check:

http://127.0.0.1:8000/health
