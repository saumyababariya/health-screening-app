"""
test_jwt_security.py — JWT Secret Hardening and Configuration Tests
===================================================================
Validates that:
1. Production and staging environments reject missing JWT_SECRET_KEY.
2. Production rejects known insecure/development default secrets.
3. Blank/whitespace secrets are rejected in all environments.
4. Valid configured secrets are accepted and function correctly.
5. Development and test environments have an explicit fallback behavior.
6. FastAPI application startup fails cleanly when misconfigured in production.
7. Secret key rotation invalidates previously issued JWT signatures.
"""

import pytest
import jwt
from fastapi.testclient import TestClient

from app.core import security
from app.main import app


class TestJWTSecretConfiguration:
    def test_production_rejects_missing_secret(self, monkeypatch):
        """Production environment must raise RuntimeError if JWT_SECRET_KEY is omitted."""
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required in production"):
            security.validate_jwt_secret()

    def test_staging_rejects_missing_secret(self, monkeypatch):
        """Staging environment must also require explicit JWT_SECRET_KEY."""
        monkeypatch.setenv("ENVIRONMENT", "staging")
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required in production"):
            security.validate_jwt_secret()

    def test_production_rejects_known_development_default(self, monkeypatch):
        """Production must reject any known development default placeholder."""
        monkeypatch.setenv("ENVIRONMENT", "production")

        for default_key in security.KNOWN_INSECURE_SECRETS:
            monkeypatch.setenv("JWT_SECRET_KEY", default_key)
            with pytest.raises(RuntimeError, match="known insecure development default"):
                security.validate_jwt_secret()

    @pytest.mark.parametrize("env_name", ["production", "development", "test"])
    @pytest.mark.parametrize("blank_value", ["", "   ", "\t\n"])
    def test_blank_secrets_rejected(self, monkeypatch, env_name, blank_value):
        """Empty or whitespace-only secrets are rejected across all environments."""
        monkeypatch.setenv("ENVIRONMENT", env_name)
        monkeypatch.setenv("JWT_SECRET_KEY", blank_value)

        with pytest.raises(ValueError, match="cannot be blank or whitespace-only"):
            security.validate_jwt_secret()

    def test_valid_configured_secret_works_in_production(self, monkeypatch):
        """A valid high-entropy secret in production is accepted and encodes/decodes correctly."""
        prod_secret = "test_valid_prod_secret_key_hex_998877665544332211"
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.setenv("JWT_SECRET_KEY", prod_secret)

        validated = security.validate_jwt_secret()
        assert validated == prod_secret

        token = security.create_access_token({"user_id": "ASHA_PROD_001"})
        payload = jwt.decode(token, prod_secret, algorithms=["HS256"])
        assert payload["user_id"] == "ASHA_PROD_001"

    def test_development_explicit_fallback(self, monkeypatch):
        """In development/test, missing JWT_SECRET_KEY falls back to the known dev key."""
        monkeypatch.setenv("ENVIRONMENT", "development")
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        assert security.validate_jwt_secret() == security.DEV_SECRET_KEY

    def test_test_environment_explicit_fallback(self, monkeypatch):
        """In test environment, missing JWT_SECRET_KEY falls back to DEV_SECRET_KEY."""
        monkeypatch.setenv("ENVIRONMENT", "test")
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        assert security.validate_jwt_secret() == security.DEV_SECRET_KEY

    def test_development_custom_secret(self, monkeypatch):
        """Development environment accepts custom secret when provided."""
        custom_key = "custom_local_dev_key_123"
        monkeypatch.setenv("ENVIRONMENT", "development")
        monkeypatch.setenv("JWT_SECRET_KEY", custom_key)

        assert security.validate_jwt_secret() == custom_key


class TestProductionStartupAndRotation:
    def test_production_startup_fails_without_secret(self, monkeypatch):
        """FastAPI startup event fails if production runs without JWT_SECRET_KEY."""
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required in production"):
            with TestClient(app):
                pass

    def test_production_startup_fails_with_default_secret(self, monkeypatch):
        """FastAPI startup event fails if production runs with known default secret."""
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.setenv("JWT_SECRET_KEY", "development_secret_key_change_me")

        with pytest.raises(RuntimeError, match="known insecure development default"):
            with TestClient(app):
                pass

    def test_token_signature_invalidation_on_rotation(self, monkeypatch):
        """
        Rotating the secret key immediately invalidates token signatures signed under the old key,
        causing signature verification failure (InvalidSignatureError).
        """
        # 1. Generate token under development key
        monkeypatch.setenv("ENVIRONMENT", "development")
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)
        old_token = security.create_access_token({"user_id": "ASHA001"})

        # Decodes cleanly with initial secret
        decoded = jwt.decode(old_token, security.DEV_SECRET_KEY, algorithms=["HS256"])
        assert decoded["user_id"] == "ASHA001"

        # 2. Rotate to a new production secret
        new_secret = "new_rotated_secure_key_112233445566778899"
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.setenv("JWT_SECRET_KEY", new_secret)
        active_secret = security.get_secret_key()
        assert active_secret == new_secret

        # 3. Old token signature is rejected by the new active secret
        with pytest.raises(jwt.InvalidSignatureError):
            jwt.decode(old_token, active_secret, algorithms=["HS256"])


class TestEnvironmentNormalizationAndFailClosed:
    @pytest.mark.parametrize("cased_env", ["Production", "PRODUCTION", "  production  ", "Prod", "PROD", "Staging"])
    def test_environment_casing_and_whitespace_normalized(self, monkeypatch, cased_env):
        """Mixed-case and padded environment names normalize properly to production enforcement."""
        monkeypatch.setenv("ENVIRONMENT", cased_env)
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required"):
            security.validate_jwt_secret()

    @pytest.mark.parametrize("unknown_env", ["custom_cloud", "live", "k8s_prod", "deployment_123"])
    def test_unknown_environments_fail_closed_to_production(self, monkeypatch, unknown_env):
        """Unrecognized environment strings fail-closed, requiring strict production secret configuration."""
        monkeypatch.setenv("ENVIRONMENT", unknown_env)
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required"):
            security.validate_jwt_secret()

    def test_missing_environment_fails_closed_without_secret(self, monkeypatch):
        """Missing ENVIRONMENT and APP_ENV variables fail closed, requiring an explicit JWT_SECRET_KEY."""
        monkeypatch.delenv("ENVIRONMENT", raising=False)
        monkeypatch.delenv("APP_ENV", raising=False)
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required in production \\(unconfigured\\)"):
            security.validate_jwt_secret()

    @pytest.mark.parametrize("empty_env", ["", "   ", "\t", "\n"])
    def test_empty_and_whitespace_environment_fails_closed_without_secret(self, monkeypatch, empty_env):
        """Empty or whitespace-only environment settings fail closed, requiring an explicit JWT_SECRET_KEY."""
        monkeypatch.setenv("ENVIRONMENT", empty_env)
        monkeypatch.delenv("APP_ENV", raising=False)
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required in production \\(unconfigured\\)"):
            security.validate_jwt_secret()

    @pytest.mark.parametrize("dev_env", ["development", "dev", "test", "testing", "local"])
    def test_explicit_development_and_test_fallback(self, monkeypatch, dev_env):
        """Explicit dev/test environment names allow the development fallback key."""
        monkeypatch.setenv("ENVIRONMENT", dev_env)
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        assert security.validate_jwt_secret() == security.DEV_SECRET_KEY

    @pytest.mark.parametrize("prod_like_env", ["production", "staging", "custom_cloud", "live", "unknown_prod"])
    def test_all_production_like_and_unknown_envs_reject_missing_and_insecure_secrets(self, monkeypatch, prod_like_env):
        """Production, staging, and arbitrary environments reject missing or known-default secrets."""
        monkeypatch.setenv("ENVIRONMENT", prod_like_env)
        monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

        with pytest.raises(RuntimeError, match="JWT_SECRET_KEY environment variable is required in production"):
            security.validate_jwt_secret()

        for insecure_key in security.KNOWN_INSECURE_SECRETS:
            monkeypatch.setenv("JWT_SECRET_KEY", insecure_key)
            with pytest.raises(RuntimeError, match="known insecure development default"):
                security.validate_jwt_secret()

    def test_token_creation_and_verification_use_same_validated_key(self, monkeypatch):
        """Token creation and verification both resolve the exact same validated secret key."""
        test_secret = "matching_key_verification_secret_prod_888999"
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.setenv("JWT_SECRET_KEY", test_secret)

        token = security.create_access_token({"user_id": "U-VERIFY-001"})
        payload = jwt.decode(token, security.get_secret_key(), algorithms=[security.ALGORITHM])
        assert payload["user_id"] == "U-VERIFY-001"

        payload2 = jwt.decode(token, security.SECRET_KEY, algorithms=[security.ALGORITHM])
        assert payload2["user_id"] == "U-VERIFY-001"

    def test_dynamic_secret_key_module_attribute(self, monkeypatch):
        """Direct access to security.SECRET_KEY reflects current validated secret dynamically."""
        test_secret = "dynamic_property_secret_test_998877"
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.setenv("JWT_SECRET_KEY", test_secret)

        # Access via module attribute
        assert security.SECRET_KEY == test_secret
        assert security.get_secret_key() == test_secret


class TestEndToEndEndpointAuthentication:
    def test_login_and_authenticated_endpoint_with_custom_secret(self, client):
        """
        Verify real HTTP endpoint login issues token signed with active secret,
        and authenticated endpoint verifies it successfully.
        """
        login_res = client.post(
            "/api/auth/login",
            json={"username": "supervisor001", "password": "supervisor123"}
        )
        assert login_res.status_code == 200
        token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Request protected supervisor endpoint
        dash_res = client.get("/api/dashboard/overview", headers=headers)
        assert dash_res.status_code == 200

    def test_token_rejected_at_endpoint_when_secret_rotated(self, client, monkeypatch):
        """
        Rotating the secret key causes previously issued endpoint tokens to return HTTP 401.
        """
        # 1. Login to obtain token under current key
        login_res = client.post(
            "/api/auth/login",
            json={"username": "supervisor001", "password": "supervisor123"}
        )
        assert login_res.status_code == 200
        old_token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {old_token}"}

        # 2. Confirm valid before rotation
        assert client.get("/api/dashboard/overview", headers=headers).status_code == 200

        # 3. Rotate key
        monkeypatch.setenv("ENVIRONMENT", "production")
        monkeypatch.setenv("JWT_SECRET_KEY", "new_e2e_rotated_secret_for_auth_445566")
        assert security.get_secret_key() == "new_e2e_rotated_secret_for_auth_445566"

        # 4. Old token is immediately rejected with 401
        res_after = client.get("/api/dashboard/overview", headers=headers)
        assert res_after.status_code == 401
        assert "Invalid authentication credentials" in res_after.json()["detail"]
