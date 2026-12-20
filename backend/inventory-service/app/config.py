"""Inventory Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class InventorySettings(BaseServiceSettings):
    service_name: str = Field(default="inventory-service")
    service_port: int = Field(default=8006)
    reservation_ttl_minutes: int = Field(default=30)


@lru_cache
def get_settings() -> InventorySettings:
    return InventorySettings()
