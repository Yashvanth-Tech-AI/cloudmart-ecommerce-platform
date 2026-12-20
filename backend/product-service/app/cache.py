"""Redis cache-aside client with versioned O(1) invalidation and graceful degradation."""

from __future__ import annotations

import hashlib
import json
import logging
import random
from typing import Any

from prometheus_client import Counter

logger = logging.getLogger("product-service.cache")

CACHE_HITS_TOTAL = Counter("ecommerce_cache_hits_total", "Redis cache hits", ["namespace"])
CACHE_MISSES_TOTAL = Counter("ecommerce_cache_misses_total", "Redis cache misses", ["namespace"])
CACHE_ERRORS_TOTAL = Counter("ecommerce_cache_errors_total", "Redis errors falling back to DB", ["operation"])


class ProductCache:
    PREFIX = "ecom:v1"
    LIST_VER_KEY = f"{PREFIX}:products:list:ver"

    def __init__(
        self,
        redis_url: str | None,
        *,
        socket_timeout: float = 1.5,
        product_ttl: int = 300,
        list_ttl: int = 120,
        category_ttl: int = 900,
        client_override: Any = None,
    ) -> None:
        self.redis_url = redis_url
        self.socket_timeout = socket_timeout
        self.product_ttl = product_ttl
        self.list_ttl = list_ttl
        self.category_ttl = category_ttl
        self._client = client_override

    async def connect(self) -> None:
        if self._client is not None or not self.redis_url:
            return
        try:
            import redis.asyncio as aioredis

            self._client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_timeout=self.socket_timeout,
                socket_connect_timeout=self.socket_timeout,
            )
            await self._client.ping()
            logger.info("Connected to Redis cache")
        except Exception as exc:
            logger.warning("Redis unavailable at startup; continuing with graceful DB fallback: %s", exc)
            self._client = None

    async def close(self) -> None:
        if self._client is not None:
            try:
                await self._client.aclose()
            except Exception:
                pass
            self._client = None

    async def ping(self) -> bool:
        if self._client is None:
            return False
        try:
            return bool(await self._client.ping())
        except Exception:
            return False

    def _ttl_with_jitter(self, base_ttl: int) -> int:
        return base_ttl + random.randint(0, max(1, min(30, base_ttl // 10)))

    async def _get_json(self, key: str, namespace: str) -> Any | None:
        if self._client is None:
            return None
        try:
            raw = await self._client.get(key)
            if raw is None:
                CACHE_MISSES_TOTAL.labels(namespace=namespace).inc()
                return None
            CACHE_HITS_TOTAL.labels(namespace=namespace).inc()
            return json.loads(raw)
        except Exception as exc:
            CACHE_ERRORS_TOTAL.labels(operation="get").inc()
            logger.warning("Redis GET failed for %s (falling back to DB): %s", key, exc)
            return None

    async def _set_json(self, key: str, value: Any, ttl: int) -> None:
        if self._client is None:
            return
        try:
            await self._client.setex(key, self._ttl_with_jitter(ttl), json.dumps(value, default=str))
        except Exception as exc:
            CACHE_ERRORS_TOTAL.labels(operation="set").inc()
            logger.warning("Redis SETEX failed for %s: %s", key, exc)

    async def get_list_version(self) -> str:
        if self._client is None:
            return "0"
        try:
            ver = await self._client.get(self.LIST_VER_KEY)
            return str(ver) if ver else "1"
        except Exception:
            CACHE_ERRORS_TOTAL.labels(operation="ver").inc()
            return "0"

    async def get_product(self, product_id: str) -> dict[str, Any] | None:
        return await self._get_json(f"{self.PREFIX}:product:{product_id}", "product_detail")

    async def set_product(self, product_id: str, payload: dict[str, Any]) -> None:
        await self._set_json(f"{self.PREFIX}:product:{product_id}", payload, self.product_ttl)

    async def get_product_list(self, query_params: dict[str, Any]) -> dict[str, Any] | None:
        ver = await self.get_list_version()
        digest = hashlib.sha256(json.dumps(query_params, sort_keys=True, default=str).encode()).hexdigest()[:24]
        return await self._get_json(f"{self.PREFIX}:products:list:v{ver}:{digest}", "product_list")

    async def set_product_list(self, query_params: dict[str, Any], payload: dict[str, Any]) -> None:
        ver = await self.get_list_version()
        digest = hashlib.sha256(json.dumps(query_params, sort_keys=True, default=str).encode()).hexdigest()[:24]
        await self._set_json(f"{self.PREFIX}:products:list:v{ver}:{digest}", payload, self.list_ttl)

    async def get_featured(self) -> list[dict[str, Any]] | None:
        return await self._get_json(f"{self.PREFIX}:products:featured", "products_featured")

    async def set_featured(self, payload: list[dict[str, Any]]) -> None:
        await self._set_json(f"{self.PREFIX}:products:featured", payload, self.product_ttl)

    async def get_categories(self) -> list[dict[str, Any]] | None:
        return await self._get_json(f"{self.PREFIX}:categories:all", "categories")

    async def set_categories(self, payload: list[dict[str, Any]]) -> None:
        await self._set_json(f"{self.PREFIX}:categories:all", payload, self.category_ttl)

    async def invalidate_product(self, product_id: str | None = None) -> None:
        if self._client is None:
            return
        try:
            keys = [f"{self.PREFIX}:products:featured", f"{self.PREFIX}:categories:all"]
            if product_id:
                keys.append(f"{self.PREFIX}:product:{product_id}")
            await self._client.delete(*keys)
            # O(1) version bump invalidates all cached paginated catalog listings safely without KEYS *
            await self._client.incr(self.LIST_VER_KEY)
        except Exception as exc:
            CACHE_ERRORS_TOTAL.labels(operation="invalidate").inc()
            logger.warning("Redis invalidation failed: %s", exc)
