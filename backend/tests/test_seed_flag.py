import pytest
from app.main import seed_demo_users_enabled


@pytest.mark.parametrize("env,flag,expected", [
    ("development", None, True), ("test", None, True), ("production", None, False),
    ("", None, False), ("production", "true", True), ("development", "false", False),
])
def test_seed_flag(monkeypatch, env, flag, expected):
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.setenv("ENVIRONMENT", env)
    if flag is None:
        monkeypatch.delenv("SEED_DEMO_USERS", raising=False)
    else:
        monkeypatch.setenv("SEED_DEMO_USERS", flag)
    assert seed_demo_users_enabled() is expected
