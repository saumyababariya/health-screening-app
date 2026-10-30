"""
Application Configuration and Environment Loader
================================================
Ensures environment variables are loaded reliably from backend/.env,
regardless of the working directory from which Uvicorn or Python is launched.

Deployment environment variables supplied by the host or CI/CD always take
precedence over local .env values (override=False).
"""

import os
import sys
from pathlib import Path
import secrets
from dotenv import load_dotenv

# Resolve the backend directory (backend/) reliably based on this file's location:
# backend/app/core/config.py -> parents[2] is backend/
BACKEND_DIR = Path(__file__).resolve().parents[2]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
ENV_FILE = BACKEND_DIR / ".env"
ENV_EXAMPLE_FILE = BACKEND_DIR / ".env.example"

KNOWN_INSECURE_SECRETS = {
    "development_secret_key_change_me",
    "change_me_to_a_long_random_secret",
    "secret",
    "secret_key",
    "changeme",
    "change_me",
}


def generate_secure_secret(length_bytes: int = 32) -> str:
    """Generates a cryptographically strong, 256-bit random hex secret key."""
    return secrets.token_hex(length_bytes)


def ensure_local_env_file() -> Path:
    """
    Ensures backend/.env exists for local development with a persistent,
    cryptographically secure JWT_SECRET_KEY.

    - Preserves existing .env file and all valid configuration settings.
    - Never overwrites an existing valid secret.
    - Does not auto-create secrets in production or staging environments.
    """
    raw_env = (os.getenv("ENVIRONMENT") or os.getenv("APP_ENV") or "").strip().lower()
    is_production = raw_env in {"production", "prod", "staging"}

    if ENV_FILE.exists():
        # .env exists; ensure it has a valid JWT_SECRET_KEY in local development
        if not is_production:
            try:
                content = ENV_FILE.read_text(encoding="utf-8")
                lines = content.splitlines()
                has_jwt_key = False
                key_needs_update = False

                for line in lines:
                    stripped = line.strip()
                    if stripped.startswith("JWT_SECRET_KEY="):
                        has_jwt_key = True
                        val = stripped.split("=", 1)[1].strip().strip("\"'")
                        if not val or val in KNOWN_INSECURE_SECRETS:
                            key_needs_update = True
                        break

                if not has_jwt_key:
                    new_secret = generate_secure_secret()
                    content = content.rstrip() + f"\n\n# Auto-generated persistent local secret\nJWT_SECRET_KEY={new_secret}\n"
                    ENV_FILE.write_text(content, encoding="utf-8")
                elif key_needs_update:
                    new_secret = generate_secure_secret()
                    new_lines = []
                    for line in lines:
                        if line.strip().startswith("JWT_SECRET_KEY="):
                            new_lines.append(f"JWT_SECRET_KEY={new_secret}")
                        else:
                            new_lines.append(line)
                    ENV_FILE.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
            except Exception:
                pass
        return ENV_FILE

    # If .env does not exist and we are not in production, initialize it
    if not is_production:
        new_secret = generate_secure_secret()
        if ENV_EXAMPLE_FILE.exists():
            try:
                template = ENV_EXAMPLE_FILE.read_text(encoding="utf-8")
                # Replace placeholder with generated persistent secret
                if "JWT_SECRET_KEY=change_me_to_a_long_random_secret" in template:
                    content = template.replace(
                        "JWT_SECRET_KEY=change_me_to_a_long_random_secret",
                        f"JWT_SECRET_KEY={new_secret}",
                    )
                else:
                    content = template + f"\nJWT_SECRET_KEY={new_secret}\n"
                ENV_FILE.write_text(content, encoding="utf-8")
                return ENV_FILE
            except Exception:
                pass

        # Fallback minimal .env if template is unavailable
        minimal_content = (
            f"# ASHA HealthScreen Local Environment Configuration\n"
            f"ENVIRONMENT=development\n"
            f"JWT_SECRET_KEY={new_secret}\n"
            f"JWT_ALGORITHM=HS256\n"
            f"JWT_ACCESS_TOKEN_EXPIRE_MINUTES=1440\n"
            f"DATABASE_URL=sqlite:///./health_screening.db\n"
            f"CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173\n"
        )
        ENV_FILE.write_text(minimal_content, encoding="utf-8")

    return ENV_FILE


def load_backend_env() -> None:
    """
    Loads backend/.env into os.environ.
    Environment variables already present in the environment (e.g. from container
    or deployment platform) take precedence (override=False).
    """
    ensure_local_env_file()
    if ENV_FILE.exists():
        load_dotenv(dotenv_path=ENV_FILE, override=False)


# Auto-load on module import
load_backend_env()
