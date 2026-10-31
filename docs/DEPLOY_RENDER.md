# Deploying to Render (demo)

Status: **prepared, not deployed.** Nothing here was run on Render; items marked NOT VERIFIED are untested assumptions.
Two Render services are needed: a **Web Service** (backend) and a **Static Site** (frontend). Deploy the backend first,
because the frontend needs its URL at build time.

## 1. Backend (Web Service)

| Setting | Value |
|---|---|
| Runtime | Python |
| Root Directory | `backend` |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| Health Check Path | `/health` |
| Python version | `3.13.15` - set env var `PYTHON_VERSION=3.13.15` (the repo also has a `.python-version` file with the same value). This is the version the tests passed on. NOT VERIFIED that Render offers this exact patch version; if the build rejects it, use the newest 3.13.x. |

Environment variables:

| Variable | Value |
|---|---|
| `ENVIRONMENT` | `production` (`APP_ENV` is used only when `ENVIRONMENT` is unset) |
| `JWT_SECRET_KEY` | long random secret, e.g. `python -c "import secrets; print(secrets.token_hex(32))"`. Required: with `ENVIRONMENT=production` the app refuses to start without it. |
| `CORS_ALLOWED_ORIGINS` | the frontend URL, e.g. `https://asha-frontend.onrender.com` (no trailing slash, no `*`) |
| `SEED_DEMO_USERS` | `true` for the demo (creates `asha001` / `supervisor001` with the public passwords from the README). Unset or `false` otherwise: in production there is **no other way to create users** yet. |
| `DATABASE_URL` | leave unset for the demo (SQLite file inside the service) |

Check after deploy: `https://<backend>.onrender.com/health` returns `{"status":"ok",...}` and `/docs` loads.

## 2. Frontend (Static Site)

| Setting | Value |
|---|---|
| Root Directory | `frontend` |
| Build Command | `npm ci && npm run build` |
| Publish Directory | `dist` |
| Environment variable | `VITE_API_URL=https://<backend>.onrender.com` (no trailing slash; baked in at **build** time, so rebuild after changing it) |
| Redirect/Rewrite rule | `/*` -> `/index.html` (rewrite), because the app uses `BrowserRouter`. NOT VERIFIED on Render. |

Without `VITE_API_URL` the app calls `http://<its own hostname>:8000`, which does not exist on Render.
After the frontend URL is known, put it into the backend's `CORS_ALLOWED_ORIGINS` and redeploy the backend.

## 3. Warnings

- **SQLite on a Render free web service is wiped on every redeploy/restart** (ephemeral disk): patients, screenings and
  predictions disappear, and the demo users are recreated. For anything persistent use a Render PostgreSQL database
  - but that needs a Postgres driver in `requirements.txt` and a migration step, neither of which exists yet.
- Free web services spin down when idle; the first request afterwards is slow (the service reloads XGBoost and SHAP,
  and the first explanation builds the SHAP explainer).
- Memory: the backend imports numpy, XGBoost, SHAP (with scikit-learn, scipy, pandas). NOT VERIFIED that this fits in the
  free tier's 512 MB.
- `SEED_DEMO_USERS=true` means anyone who reads the README can log in. Use it only for a throw-away demo with fake data.
- No per-user data scoping exists: any logged-in user can read any patient. See [known_limitations.md](known_limitations.md).
- Service worker: after a frontend redeploy, users may need one reload to pick up the new precache.
