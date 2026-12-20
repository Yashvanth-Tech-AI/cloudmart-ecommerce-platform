"""User Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class UserSettings(BaseServiceSettings):
    service_name: str = Field(default="user-service")
    service_port: int = Field(default=8002)


@lru_cache
def get_settings() -> UserSettings:
    return UserSettings()
