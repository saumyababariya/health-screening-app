# ASHA HealthScreen

A community screening PWA for ASHA workers and their supervisors. It screens adults for hypertension, diabetes and
cardiovascular (CVD) risk. The results are **screening and decision support only, not a diagnosis**, and the models are
not validated on Indian field data.

## Architecture (edge + cloud)

```
React/Vite PWA (frontend/)                           FastAPI (backend/)
 screening form ─► offline queue (IndexedDB)  ─sync─► /api/patients, /api/screenings
 edge scorer (edge/, plain JS) gives an             ─► /api/screenings/{id}/predict  (authoritative, saved)
 instant provisional result offline                 ─► /api/screenings/{id}/explanation (SHAP, supervisor only)
 supervisor dashboard + patient detail              ─► /api/dashboard/*   (supervisor only)
```

* `frontend/` React + Vite PWA (service worker, offline queue, dashboard).
* `backend/` FastAPI + SQLAlchemy (SQLite by default), JWT auth, roles `ASHA` and `SUPERVISOR`.
* `backend/app/ml/` portable v2 models in `artifacts/v2/` (JSON, no pickle): hypertension rule, diabetes XGBoost,
  CVD logistic regression. See [docs/ml_pipeline.md](docs/ml_pipeline.md).
* `edge/` dependency-free JS scorer with the same results as the server; copied into `frontend/src/edge/` by
  `npm run sync:edge` (runs automatically before `npm run build`). See [docs/edge_scoring.md](docs/edge_scoring.md).
* `ml/` training, tuning and evaluation scripts and results (not needed to run the app).

## Run on a laptop

Requirements: Python 3.13 (the version the tests were run on) and Node.js 18+.

Backend (port 8000):
```bash
cd backend
python -m venv venv
venv\Scripts\activate            # Windows;  source venv/bin/activate on Linux/macOS
pip install -r requirements-dev.txt
cp .env.example .env             # optional; a development .env is created on first start if missing
uvicorn app.main:app --reload
```
API docs: http://127.0.0.1:8000/docs, health check: http://127.0.0.1:8000/health.

Frontend (port 5173):
```bash
cd frontend
npm install
npm run dev                      # http://localhost:5173
```
The frontend calls `http://<current hostname>:8000` unless `VITE_API_URL` is set (see `frontend/.env.example`).
For a production-like check: `npm run build` then `npx vite preview` (port 4173).

## Voice-assisted screening

ASHA workers can dictate screening notes in English, Hindi, or Gujarati, then review the extracted CBAC fields before continuing to the screening form. Voice extraction requires an internet connection. Manual entry is available if extraction fails.

Set `GROQ_API_KEY` in `backend/.env` and restart the backend to enable voice extraction. For local testing and evaluation with fictional recordings, see the [backend voice guide](backend/README.md#voice-extraction) and [API contract](API_CONTRACT.md).

## Environment variables (backend, see `backend/.env.example`)

| Variable | Meaning |
|---|---|
| `ENVIRONMENT` (or `APP_ENV`) | `development`/`test`/`local` = dev mode. Anything else, or unset, = production: a strong `JWT_SECRET_KEY` is required. |
| `JWT_SECRET_KEY` | Signing secret. Required in production. |
| `JWT_ALGORITHM`, `JWT_ACCESS_TOKEN_EXPIRE_MINUTES` | Defaults `HS256`, `1440` (24 h). |
| `DATABASE_URL` | Default `sqlite:///./health_screening.db` (inside `backend/`). |
| `CORS_ALLOWED_ORIGINS` (also `ALLOWED_ORIGINS`) | Comma-separated frontend origins. |
| `SEED_DEMO_USERS` | Create the demo accounts at startup. Default: true only in development environments. |

Frontend: `VITE_API_URL` (build time).

## Demo accounts (development / demo only)

Created at startup when `SEED_DEMO_USERS` is true. Both have publicly known passwords: never enable them with real data.

| Role | Username | Password |
|---|---|---|
| ASHA worker | `asha001` | `asha123` |
| Supervisor | `supervisor001` | `supervisor123` |

There is no registration endpoint; see [docs/known_limitations.md](docs/known_limitations.md).

## Tests

```bash
cd backend && pytest                       # uses an in-memory database
cd edge && npm test                        # offline scorer parity with the Python models
cd frontend && npm run lint
cd frontend && npm run build               # must run before the tests: test_sw_precache.js reads dist/
# start the backend (any temporary DATABASE_URL, ENVIRONMENT=development) on port 8000, then:
cd frontend && npm test                    # test_e2e_scenarios.js logs in as asha001/supervisor001 against it
```

## More documentation

[docs/ml_pipeline.md](docs/ml_pipeline.md), [docs/edge_scoring.md](docs/edge_scoring.md),
[docs/explanation_endpoint.md](docs/explanation_endpoint.md), [docs/feature-schema.md](docs/feature-schema.md),
[docs/integration_field_mapping.md](docs/integration_field_mapping.md), [docs/known_limitations.md](docs/known_limitations.md),
[docs/DEPLOY_RENDER.md](docs/DEPLOY_RENDER.md).
