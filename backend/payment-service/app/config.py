"""Payment Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class PaymentSettings(BaseServiceSettings):
    service_name: str = Field(default="payment-service")
    service_port: int = Field(default=8007)
    outbox_poll_interval_seconds: float = Field(default=3.0)


@lru_cache
def get_settings() -> PaymentSettings:
    return PaymentSettings()
