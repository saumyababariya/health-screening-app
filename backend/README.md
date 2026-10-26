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
