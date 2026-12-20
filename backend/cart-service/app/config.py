"""Cart Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class CartSettings(BaseServiceSettings):
    service_name: str = Field(default="cart-service")
    service_port: int = Field(default=8004)

    product_service_url: str = Field(default="http://127.0.0.1:8003/api/products")
    inventory_service_url: str = Field(default="http://127.0.0.1:8006/api/inventory")
    tax_rate: float = Field(default=0.08)
    free_shipping_threshold_cents: int = Field(default=10000)
    flat_shipping_cents: int = Field(default=999)


@lru_cache
def get_settings() -> CartSettings:
    return CartSettings()
