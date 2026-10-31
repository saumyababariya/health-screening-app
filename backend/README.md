# ASHA HealthScreen Backend

Backend API for the ASHA HealthScreen community screening application.

## Technology

- Python 3.13, FastAPI, Uvicorn, SQLAlchemy (SQLite by default), PyJWT + bcrypt
- ML inference: numpy, XGBoost, SHAP (portable v2 models, see `../docs/ml_pipeline.md`)

## Development Setup

```bash
python -m venv venv
venv\Scripts\activate            # Windows; source venv/bin/activate on Linux/macOS
pip install -r requirements-dev.txt   # runtime + pytest/httpx; requirements.txt = runtime only
cp .env.example .env                  # optional, a development .env is created on first start if missing
uvicorn app.main:app --reload
```

- API: http://127.0.0.1:8000, Swagger: http://127.0.0.1:8000/docs, health: http://127.0.0.1:8000/health
- Tests: `pytest` (in-memory database; the dev database file is not used by the test client).
- Demo accounts `asha001` / `supervisor001` are created at startup when `SEED_DEMO_USERS` is true
  (default only in development environments). Passwords: see the root README. Development only.
- All variables are listed in `.env.example`.

## Configuration & Security

The backend reads configuration from environment variables or a `.env` file in the `backend/` directory (see `.env.example`).

### Deployment Environments

- `ENVIRONMENT=development` (or `test`, `local`):
  Explicitly enables local development and test modes, allowing fallback to the development JWT secret when `JWT_SECRET_KEY` is not provided.
- `ENVIRONMENT=production` (or `staging`, or unconfigured/missing):
  Any unconfigured, missing, empty, or non-development environment setting **fails closed** to production mode and strictly requires `JWT_SECRET_KEY` to be set to a high-entropy secret.
  The server process will abort startup immediately if `JWT_SECRET_KEY` is missing, blank, or set to a known development default.

### Generating a Production Secret

Generate a 256-bit cryptographically secure secret:

```bash
# Python:
python -c "import secrets; print(secrets.token_hex(32))"

# OpenSSL:
openssl rand -hex 32
```
