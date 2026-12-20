"""FastAPI entry point for Cart Service (:8004)."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI

from ecommerce_shared.common.app_factory import create_service_app
from ecommerce_shared.common.database import DatabaseManager
from ecommerce_shared.common.http_client import ResilientHttpClient
from ecommerce_shared.security.dependencies import build_auth_dependencies

from .config import CartSettings, get_settings
from .routes import build_cart_router


def create_app(
    settings_override: CartSettings | None = None,
    product_client_override: ResilientHttpClient | None = None,
    inventory_client_override: ResilientHttpClient | None = None,
) -> FastAPI:
    settings = settings_override or get_settings()
    db = DatabaseManager(
        write_url=settings.database_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle,
        echo=settings.db_echo,
    )
    product_client = product_client_override or ResilientHttpClient(settings.product_service_url)
    inventory_client = inventory_client_override or ResilientHttpClient(settings.inventory_service_url)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        await db.dispose()

    async def readiness_check():
        return {"database": {"ok": await db.check_health()}}

    app = create_service_app(
        settings=settings,
        title="CloudMart Cart Service",
        description="Shopping cart management, authoritative price lookup, and totals calculation.",
        lifespan=lifespan,
        readiness_check=readiness_check,
    )

    deps = build_auth_dependencies(lambda: settings)
    router = build_cart_router(
        get_write_db=db.get_write_session,
        get_current_user=deps["get_current_user"],
        get_settings=lambda: settings,
        get_product_client=lambda: product_client,
        get_inventory_client=lambda: inventory_client,
    )
    app.include_router(router, prefix="/api/cart")
    app.include_router(router, prefix="/cart", include_in_schema=False)

    app.state.db = db
    app.state.settings = settings
    return app


app = create_app()
