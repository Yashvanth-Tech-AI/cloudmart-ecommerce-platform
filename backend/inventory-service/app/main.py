"""FastAPI entry point for Inventory Service (:8006)."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI

from ecommerce_shared.common.app_factory import create_service_app
from ecommerce_shared.common.database import DatabaseManager
from ecommerce_shared.common.rabbitmq import RabbitMQPublisher
from ecommerce_shared.security.dependencies import build_auth_dependencies

from .config import InventorySettings, get_settings
from .routes import build_inventory_router


def create_app(settings_override: InventorySettings | None = None) -> FastAPI:
    settings = settings_override or get_settings()
    db = DatabaseManager(
        write_url=settings.database_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle,
        echo=settings.db_echo,
    )
    publisher = RabbitMQPublisher(settings.rabbitmq_url, settings.rabbitmq_exchange)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await publisher.connect()
        yield
        await publisher.close()
        await db.dispose()

    async def readiness_check():
        return {"database": {"ok": await db.check_health()}}

    app = create_service_app(
        settings=settings,
        title="CloudMart Inventory Service",
        description="Authoritative stock management, atomic reservations, oversell prevention, and low-stock alerts.",
        lifespan=lifespan,
        readiness_check=readiness_check,
    )

    deps = build_auth_dependencies(lambda: settings)
    router = build_inventory_router(
        get_write_db=db.get_write_session,
        get_settings=lambda: settings,
        get_publisher=lambda: publisher,
        require_admin=deps["require_admin"],
        require_internal_or_admin=deps["require_internal_or_admin"],
    )
    app.include_router(router, prefix="/api/inventory")
    app.include_router(router, prefix="/inventory", include_in_schema=False)

    app.state.db = db
    app.state.settings = settings
    return app


app = create_app()
