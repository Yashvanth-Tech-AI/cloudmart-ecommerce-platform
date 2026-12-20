"""FastAPI entry point for Auth Service (:8001)."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI

from ecommerce_shared.common.app_factory import create_service_app
from ecommerce_shared.common.database import DatabaseManager
from ecommerce_shared.common.rabbitmq import RabbitMQPublisher
from ecommerce_shared.security.dependencies import build_auth_dependencies

from .config import AuthSettings, get_settings
from .routes import build_auth_router
from .service import AuthService


def create_app(settings_override: AuthSettings | None = None) -> FastAPI:
    settings = settings_override or get_settings()
    db = DatabaseManager(
        write_url=settings.database_url,
        read_url=settings.database_read_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle,
        echo=settings.db_echo,
    )
    publisher = RabbitMQPublisher(settings.rabbitmq_url, settings.rabbitmq_exchange)
    auth_service = AuthService(settings=settings, publisher=publisher)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await publisher.connect()
        yield
        await publisher.close()
        await db.dispose()

    async def readiness_check():
        db_ok = await db.check_health()
        return {"database": {"ok": db_ok}}

    app = create_service_app(
        settings=settings,
        title="CloudMart Auth Service",
        description="Authentication, Argon2id credentials, RS256 JWT issuance, refresh token rotation, and RBAC.",
        lifespan=lifespan,
        readiness_check=readiness_check,
    )

    deps = build_auth_dependencies(lambda: settings)
    router = build_auth_router(
        get_db=db.get_write_session,
        get_auth_service=lambda: auth_service,
        get_current_user=deps["get_current_user"],
        require_admin=deps["require_admin"],
    )

    # Primary Internal ALB path + direct alias
    app.include_router(router, prefix="/api/auth")
    app.include_router(router, prefix="/auth", include_in_schema=False)

    app.state.db = db
    app.state.settings = settings
    app.state.publisher = publisher
    return app


app = create_app()
