"""
test_health_cors.py — Health Endpoint and CORS Tests
=====================================================
Focused tests for:
  - GET /health  (no auth required, always returns 200)
  - GET /        (root endpoint sanity check)
  - CORS preflight behaviour for the Vite dev-server origins
  - Unauthenticated access to protected endpoints returns 401/403

Uses the shared in-memory test database from conftest.py so the development
database is never touched and all three test files share one consistent DB
override.

Run from backend/ directory with the venv active:
    pytest test_health_cors.py -v
"""

import pytest

VITE_ORIGIN = "http://localhost:5173"


# ---------------------------------------------------------------------------
# /health  &  / (root)
# ---------------------------------------------------------------------------

class TestHealthEndpoint:
    def test_health_returns_200(self, client):
        r = client.get("/health")
        assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"

    def test_health_json_structure(self, client):
        r = client.get("/health")
        body = r.json()
        assert body["status"] == "ok"
        assert body["service"] == "asha-healthscreen-api"

    def test_health_no_auth_required(self, client):
        """Endpoint must be reachable with zero auth headers."""
        r = client.get("/health", headers={})
        assert r.status_code == 200

    def test_root_returns_200(self, client):
        r = client.get("/")
        assert r.status_code == 200
        assert "message" in r.json()


# ---------------------------------------------------------------------------
# CORS
# ---------------------------------------------------------------------------

class TestCORSHeaders:
    def test_cors_preflight_localhost_5173(self, client):
        """OPTIONS preflight from the Vite origin must be accepted."""
        r = client.options(
            "/health",
            headers={
                "Origin": VITE_ORIGIN,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        # Starlette returns 200 for preflight when origin is allowed
        assert r.status_code == 200, f"Preflight failed: {r.status_code} {r.text}"
        assert r.headers.get("access-control-allow-origin") == VITE_ORIGIN

    def test_cors_simple_request_localhost_5173(self, client):
        """Simple GET with Origin header must echo the allowed origin back."""
        r = client.get("/health", headers={"Origin": VITE_ORIGIN})
        assert r.status_code == 200
        assert r.headers.get("access-control-allow-origin") == VITE_ORIGIN

    def test_cors_simple_request_127_0_0_1(self, client):
        """127.0.0.1 variant must also be allowed."""
        r = client.get("/health", headers={"Origin": "http://127.0.0.1:5173"})
        assert r.status_code == 200
        assert r.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"

    def test_cors_disallows_unknown_origin(self, client):
        """Requests from an unlisted origin must NOT echo it back."""
        r = client.get("/health", headers={"Origin": "http://evil.example.com"})
        acao = r.headers.get("access-control-allow-origin", "")
        assert "evil.example.com" not in acao

    def test_cors_authorization_header_allowed(self, client):
        """Authorization header must appear in Allow-Headers for the Vite origin."""
        r = client.options(
            "/api/auth/login",
            headers={
                "Origin": VITE_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert r.status_code == 200
        allow_headers = r.headers.get("access-control-allow-headers", "").lower()
        assert "authorization" in allow_headers, (
            f"Authorization not in allow-headers: {allow_headers!r}"
        )

    def test_cors_preflight_screenings_127_0_0_1_4173(self, client):
        """OPTIONS preflight for /api/screenings from preview origin 127.0.0.1:4173 must be accepted."""
        origin = "http://127.0.0.1:4173"
        r = client.options(
            "/api/screenings",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert r.status_code == 200, f"Preflight failed: {r.status_code} {r.text}"
        assert r.headers.get("access-control-allow-origin") == origin
        assert r.headers.get("access-control-allow-credentials") == "true"
        allow_methods = r.headers.get("access-control-allow-methods", "")
        assert "POST" in allow_methods
        allow_headers = r.headers.get("access-control-allow-headers", "").lower()
        assert "authorization" in allow_headers
        assert "content-type" in allow_headers

    def test_cors_preflight_screenings_localhost_4173(self, client):
        """OPTIONS preflight for /api/screenings from preview origin localhost:4173 must be accepted."""
        origin = "http://localhost:4173"
        r = client.options(
            "/api/screenings",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert r.status_code == 200
        assert r.headers.get("access-control-allow-origin") == origin


# ---------------------------------------------------------------------------
# Auth guard smoke tests (verifies auth is NOT broken)
# ---------------------------------------------------------------------------

class TestAuthGuardIntact:
    def test_protected_endpoint_requires_auth(self, client):
        """POST /api/patients without a token must still be rejected."""
        r = client.post(
            "/api/patients",
            json={"name": "Ghost", "age": 30, "gender": "male"},
        )
        assert r.status_code in (401, 403), (
            f"Expected 401 or 403 without auth, got {r.status_code}"
        )

    def test_invalid_token_rejected(self, client):
        r = client.get(
            "/api/patients/P-0000",
            headers={"Authorization": "Bearer not.a.real.token"},
        )
        assert r.status_code == 401

    def test_docs_accessible(self, client):
        """/docs must remain reachable without auth."""
        r = client.get("/docs")
        assert r.status_code == 200
