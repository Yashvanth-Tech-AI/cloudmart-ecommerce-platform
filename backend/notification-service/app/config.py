"""Notification Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class NotificationSettings(BaseServiceSettings):
    service_name: str = Field(default="notification-service")
    service_port: int = Field(default=8008)

    email_provider: str = Field(default="log")  # "smtp" | "log"
    smtp_host: str = Field(default="localhost")
    smtp_port: int = Field(default=587)
    smtp_use_tls: bool = Field(default=True)
    smtp_username: str | None = Field(default=None)
    smtp_password: str | None = Field(default=None)
    email_from_address: str = Field(default="noreply@cloudmart.local")
    email_from_name: str = Field(default="CloudMart Store")
    ops_alert_email: str = Field(default="ops-oncall@cloudmart.local")


@lru_cache
def get_settings() -> NotificationSettings:
    return NotificationSettings()
