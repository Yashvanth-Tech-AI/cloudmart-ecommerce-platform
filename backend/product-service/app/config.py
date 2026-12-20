"""Product Service configuration."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field

from ecommerce_shared.common.config import BaseServiceSettings


class ProductSettings(BaseServiceSettings):
    service_name: str = Field(default="product-service")
    service_port: int = Field(default=8003)

    redis_url: str | None = Field(default=None)
    redis_socket_timeout_seconds: float = Field(default=1.5)
    redis_product_ttl_seconds: int = Field(default=300)
    redis_list_ttl_seconds: int = Field(default=120)
    redis_category_ttl_seconds: int = Field(default=900)


@lru_cache
def get_settings() -> ProductSettings:
    return ProductSettings()
