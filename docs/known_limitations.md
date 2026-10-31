# Known limitations

Facts below were checked in the code at the time of writing. They describe what the demo/MVP does **not** do yet.

## Security and access
- **No per-user ownership scoping.** Any authenticated user (ASHA or supervisor) can read any patient or screening:
  `GET /api/patients/{id}`, `/api/patients/{id}/history`, `/api/patients/{id}/screenings`, `GET /api/screenings/{id}`.
  `POST /api/patients` and `POST /api/predictions` accept any authenticated role, and `POST /api/screenings/{id}/predict`
  works for any authenticated user. Only `POST /api/screenings` (ASHA) and `/api/dashboard/*` plus
  `GET /api/screenings/{id}/explanation` (supervisor) are role-restricted.
- **`POST /predict` is unauthenticated.** The frontend does not use it; the backend tests do (they check the response
  shape). Add `Depends(get_current_user)` and send a token in those tests before real use.
- **No rate limiting** on login or any other route.
- **JWT lasts 24 h by default, no refresh and no revocation.** The frontend keeps it in localStorage.
- **Minimal audit log:** only successful logins are written to `audit_logs`. Failed logins, patient/screening
  creation, predictions and explanation views are not.
- **No user management.** There is no registration endpoint or admin script. The only accounts are the demo ones
  (`asha001`, `supervisor001`) created when `SEED_DEMO_USERS` is true; their passwords are public.
- **`config.py` writes `backend/.env` on import** when it is missing (or when it holds a known insecure
  `JWT_SECRET_KEY`) in a non-production environment.
- **Aadhaar check is a mock** (`frontend/src/services/aadhaar.js`): it does not call any real verification service.

## Data and operations
- **SQLite only in practice.** Tables are created with `create_all` at import; there are no migrations. Moving to
  PostgreSQL needs a driver, `DATABASE_URL` and a migration tool (e.g. Alembic). On a host with an ephemeral disk, SQLite
  data is lost on redeploy.
- **Deprecation warnings** (about 700 in the test run): `datetime.utcnow()`, pydantic `from_orm` and v1-style
  `@validator`. They still work on the pinned versions but will break on future major versions.
- **Only Python 3.13 was tested.** The repo contains bytecode from 3.14 (`__pycache__/*314*`), but 3.14 was not verified
  with the pinned `requirements.txt`.

## Model behaviour
- **Screening support, not diagnosis.** Models were trained on public datasets, are calibrated for adults only
  (age >= 18; younger patients get no prediction), and are not validated on Indian field data. The CVD model is weak
  (held-out ROC-AUC 0.70, see [ml_pipeline.md](ml_pipeline.md)).
- **Estimated fields.** The screening form does not collect heart rate or cigarettes per day. The adapter uses the
  CVD training median heart rate (75 bpm) and, for current smokers, the median 20 cigarettes/day. These are listed in
  `meta.estimatedFields` of the response and shown in the UI.
- **The two predict routes can give different CVD probabilities for the same person.**
  `POST /api/screenings/{id}/predict` goes through the adapter (estimates above). `POST /predict` takes the values
  as sent and defaults `cigsPerDay` to 0 and `heartRate` is required. Example seen in testing: 41.6 % vs 51.6 %.
  Use the screening route (it is the one the app uses and it saves the result).
- **The hypertension card has `probability: null` by design.** It is a fixed rule (`sysBP >= 140 OR diaBP >= 90`),
  not a probability; `method` is `"rule"`.
- **Explanations need a saved prediction.** `GET /api/screenings/{id}/explanation` reports "unavailable" for a disease
  until `POST /api/screenings/{id}/predict` has run for that screening. Offline (edge) results have no SHAP factors.

## Repository
- The ML training data and model pickles (`ml/data/**/*.pkl`, `ml/scripts/results/final_models/*.pkl`) are no longer
  tracked in git (they stay on disk locally), so a fresh clone cannot re-run the `ml/` scripts or tests that read them.
  Some ML scripts (`package_artifacts.py`, `cold_start_verify.py`) still refer to the old v1 pickles.
