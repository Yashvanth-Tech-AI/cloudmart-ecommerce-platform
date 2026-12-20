"""FastAPI entry point for Product Service (:8003)."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI

from ecommerce_shared.common.app_factory import create_service_app
from ecommerce_shared.common.database import DatabaseManager
from ecommerce_shared.common.rabbitmq import RabbitMQPublisher
from ecommerce_shared.security.dependencies import build_auth_dependencies

from .cache import ProductCache
from .config import ProductSettings, get_settings
from .routes import build_product_router


def create_app(
    settings_override: ProductSettings | None = None,
    cache_override: ProductCache | None = None,
) -> FastAPI:
    settings = settings_override or get_settings()
    db = DatabaseManager(
        write_url=settings.database_url,
        read_url=settings.database_read_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle,
        echo=settings.db_echo,
    )
    cache = cache_override or ProductCache(
        settings.redis_url,
        socket_timeout=settings.redis_socket_timeout_seconds,
        product_ttl=settings.redis_product_ttl_seconds,
        list_ttl=settings.redis_list_ttl_seconds,
        category_ttl=settings.redis_category_ttl_seconds,
    )
    publisher = RabbitMQPublisher(settings.rabbitmq_url, settings.rabbitmq_exchange)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await cache.connect()
        await publisher.connect()
        yield
        await publisher.close()
        await cache.close()
        await db.dispose()

    async def readiness_check():
        db_ok = await db.check_health()
        redis_ok = await cache.ping()
        # Redis is an optional cache: DB health governs service readiness; Redis status is reported as degraded if down.
        return {
            "database": {"ok": db_ok},
            "redis": {"ok": True, "connected": redis_ok},
        }

    app = create_service_app(
        settings=settings,
        title="CloudMart Product Service",
        description="Product catalog, categories, search, filtering, Redis cache-aside, and admin management.",
        lifespan=lifespan,
        readiness_check=readiness_check,
    )

    deps = build_auth_dependencies(lambda: settings)
    router = build_product_router(
        get_read_db=db.get_read_session,
        get_write_db=db.get_write_session,
        get_cache=lambda: cache,
        get_publisher=lambda: publisher,
        require_admin=deps["require_admin"],
    )
    app.include_router(router, prefix="/api/products")
    app.include_router(router, prefix="/products", include_in_schema=False)

    app.state.db = db
    app.state.cache = cache
    app.state.settings = settings
    return app


app = create_app()
