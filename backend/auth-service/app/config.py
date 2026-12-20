"""Auth Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class AuthSettings(BaseServiceSettings):
    service_name: str = Field(default="auth-service")
    service_port: int = Field(default=8001)

    jwt_private_key_path: str | None = Field(default=None)
    jwt_private_key_pem: str | None = Field(default=None)
    jwt_access_token_expire_minutes: int = Field(default=15)
    jwt_refresh_token_expire_days: int = Field(default=7)

    max_failed_login_attempts: int = Field(default=5)
    lockout_minutes: int = Field(default=15)
    password_reset_expire_minutes: int = Field(default=30)
    expose_reset_token_in_dev: bool = Field(default=False)


@lru_cache
def get_settings() -> AuthSettings:
    return AuthSettings()
