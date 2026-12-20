"""Order Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class OrderSettings(BaseServiceSettings):
    service_name: str = Field(default="order-service")
    service_port: int = Field(default=8005)

    user_service_url: str = Field(default="http://127.0.0.1:8002/api/users")
    product_service_url: str = Field(default="http://127.0.0.1:8003/api/products")
    cart_service_url: str = Field(default="http://127.0.0.1:8004/api/cart")
    inventory_service_url: str = Field(default="http://127.0.0.1:8006/api/inventory")
    payment_service_url: str = Field(default="http://127.0.0.1:8007/api/payments")

    outbox_poll_interval_seconds: float = Field(default=3.0)
    tax_rate: float = Field(default=0.08)
    free_shipping_threshold_cents: int = Field(default=10000)
    flat_shipping_cents: int = Field(default=999)


@lru_cache
def get_settings() -> OrderSettings:
    return OrderSettings()
