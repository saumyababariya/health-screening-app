import os
from datetime import datetime, timedelta
import jwt
import bcrypt

from app.core import config

DEV_SECRET_KEY = "development_secret_key_change_me"
DEV_ENVIRONMENTS = {"development", "dev", "test", "testing", "local"}
KNOWN_INSECURE_SECRETS = {
    "development_secret_key_change_me",
    "change_me_to_a_long_random_secret",
    "secret",
    "secret_key",
    "changeme",
    "change_me",
}


def validate_jwt_secret(env: str = None, secret: str = None) -> str:
    """
    Validates JWT secret key configuration according to deployment environment.

    - In development/test environments ('development', 'dev', 'test', 'testing', 'local'):
      * Rejects blank or whitespace-only JWT_SECRET_KEY with ValueError.
      * Falls back to DEV_SECRET_KEY if JWT_SECRET_KEY is unset.
      * Returns the configured secret if explicitly provided.
    - In all other environments (fail-closed, including 'production', 'prod', 'staging', etc.):
      * Rejects missing/unset JWT_SECRET_KEY with RuntimeError.
      * Rejects blank or whitespace-only JWT_SECRET_KEY with ValueError.
      * Rejects known insecure/development defaults with RuntimeError.
    """
    if env is not None:
        raw_env = env
    else:
        raw_env = os.getenv("ENVIRONMENT")
        if raw_env is None:
            raw_env = os.getenv("APP_ENV")

    # If environment is missing, empty, or whitespace-only, fail-closed to unconfigured (production-like)
    if raw_env is None or not raw_env.strip():
        clean_env = "unconfigured"
    else:
        clean_env = raw_env.strip().lower()

    if secret is None:
        raw_secret = os.getenv("JWT_SECRET_KEY")
    else:
        raw_secret = secret

    # Blank / whitespace-only secret is strictly invalid in any environment
    if raw_secret is not None and not raw_secret.strip():
        raise ValueError("JWT_SECRET_KEY cannot be blank or whitespace-only.")

    is_dev = clean_env in DEV_ENVIRONMENTS

    if not is_dev:
        if raw_secret is None:
            raise RuntimeError(
                f"Production startup failed: JWT_SECRET_KEY environment variable is required "
                f"in production ({clean_env}) environments and cannot be omitted."
            )
        clean_secret = raw_secret.strip()
        if clean_secret in KNOWN_INSECURE_SECRETS:
            raise RuntimeError(
                "Production startup failed: JWT_SECRET_KEY is using a known insecure "
                "development default. A unique, high-entropy secret must be configured in production."
            )
        return clean_secret

    # Non-production (development, test) fallback
    if raw_secret is None:
        return DEV_SECRET_KEY
    return raw_secret.strip()


def get_secret_key() -> str:
    """Returns the validated JWT secret key according to the active environment."""
    return validate_jwt_secret()


# Validate configuration on module import to fail fast if misconfigured
validate_jwt_secret()

ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("JWT_ACCESS_TOKEN_EXPIRE_MINUTES", "1440"))


def __getattr__(name: str):
    """Dynamic attribute fallback so accessing security.SECRET_KEY never becomes stale."""
    if name == "SECRET_KEY":
        return get_secret_key()
    raise AttributeError(f"module '{__name__}' has no attribute '{name}'")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(
        plain_password.encode('utf-8'),
        hashed_password.encode('utf-8')
    )

def get_password_hash(password: str) -> str:
    return bcrypt.hashpw(
        password.encode('utf-8'),
        bcrypt.gensalt()
    ).decode('utf-8')

def create_access_token(data: dict, expires_delta: timedelta = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, get_secret_key(), algorithm=ALGORITHM)
    return encoded_jwt
