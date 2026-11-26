# ASHA HealthScreen Backend

Backend API for the ASHA HealthScreen community screening application.

## Technology

- Python 3.13, FastAPI, Uvicorn, SQLAlchemy (SQLite by default), PyJWT + bcrypt
- ML inference: numpy, XGBoost, SHAP (portable v2 models, see `../docs/ml_pipeline.md`)

## Development Setup

```bash
python -m venv venv
venv\Scripts\activate            # Windows; source venv/bin/activate on Linux/macOS
pip install -r requirements-dev.txt   # runtime dependencies + pytest
cp .env.example .env                  # optional, a development .env is created on first start if missing
uvicorn app.main:app --reload
```

- API: http://127.0.0.1:8000, Swagger: http://127.0.0.1:8000/docs, health: http://127.0.0.1:8000/health
- Tests: `pytest` (in-memory database; the dev database file is not used by the test client).
- Demo accounts `asha001` / `supervisor001` are created at startup when `SEED_DEMO_USERS` is true
  (default only in development environments). Passwords: see the root README. Development only.
- All variables are listed in `.env.example`.

## Voice extraction

Create a [Groq API key](https://console.groq.com/keys) and set `GROQ_API_KEY` in the backend environment or `backend/.env`. Restart the backend after changing it. The optional `GROQ_STT_MODEL` and `GROQ_EXTRACTION_MODEL` settings default to `whisper-large-v3` and `openai/gpt-oss-20b`. The extraction model must support strict structured outputs. The app accepts recordings up to 10 MB.

Start the app from `backend`. Use a local demo login at `POST /api/auth/login` in [Swagger](http://127.0.0.1:8000/docs). Set `$token` to the returned `access_token` and run this in PowerShell with a fictional WAV file.

```powershell
curl.exe -sS http://127.0.0.1:8000/api/extract/audio `
  -H "Authorization: Bearer $token" `
  -F "file=@audio_eval/clip.wav;type=audio/wav" `
  -F "language=en"
```

Omitting `patient_id` leaves `attachment_id` null. To test storage, add a `patient_id` for an existing fictional patient and verify the returned ID through the attachment list. Use the same endpoint to test real Chrome WebM and Safari MP4 recordings with their matching MIME types.

Run the mocked tests from `backend` with `python -m pytest -q tests/test_multimodal_attachments.py`. Run `python -m pytest -q` for the full backend suite. The mocked tests require no Groq key.

### Evaluate a folder of recordings

Put fictional clips and `ground_truth.csv` in the ignored `backend/audio_eval/` folder. Use one row per clip, name files with their extensions, and leave a field blank whenever it was not stated. The following header includes the optional `language` column, which defaults to `en` when blank or omitted.

```csv
filename,language,age,gender,smoking_history,alcohol_use,physical_activity,waist_circumference,systolic_bp,diastolic_bp,blood_glucose,height,weight,bmi,family_history_diabetes,family_history_hypertension,family_history_heart_disease,prev_diabetes,prev_hypertension,prev_cvd,on_bp_medication,symptoms,notes
```

From `backend`, run `python -m scripts.eval_audio audio_eval --delay 12`. This calls Groq and reports exact per-field accuracy, exact matches for stated fields, false fills of unmentioned fields, and individual mismatches. Free-text fields use exact comparison after trimming surrounding whitespace. Provider or file failures are listed separately and cause a nonzero exit status. Increase the delay if your organization hits its provider rate limit.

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
