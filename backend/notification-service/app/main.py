"""FastAPI entry point for Notification Service (:8008) with RabbitMQ Event Consumer."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI

from ecommerce_shared.common.app_factory import create_service_app
from ecommerce_shared.common.database import DatabaseManager
from ecommerce_shared.common.rabbitmq import RabbitMQConsumer
from ecommerce_shared.security.dependencies import build_auth_dependencies

from .config import NotificationSettings, get_settings
from .dispatcher import NotificationDispatcher
from .routes import build_notification_router


def create_app(settings_override: NotificationSettings | None = None) -> FastAPI:
    settings = settings_override or get_settings()
    db = DatabaseManager(
        write_url=settings.database_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle,
        echo=settings.db_echo,
    )
    dispatcher = NotificationDispatcher(settings=settings)
    consumer = RabbitMQConsumer(
        settings.rabbitmq_url,
        exchange_name=settings.rabbitmq_exchange,
        queue_name="notification.events.q",
        binding_keys=[
            "auth.user.registered",
            "auth.password.reset_requested",
            "order.*",
            "payment.*",
            "inventory.low_stock",
        ],
        prefetch_count=settings.rabbitmq_prefetch_count,
    )

    async def handle_event(event: dict[str, Any]) -> None:
        async with db.write_session_factory() as session:
            await dispatcher.process_domain_event(session, event)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await consumer.start(handle_event)
        yield
        await consumer.close()
        await db.dispose()

    async def readiness_check():
        db_ok = await db.check_health()
        return {
            "database": {"ok": db_ok},
            "rabbitmq_consumer": {"ok": True, "connected": consumer.is_connected},
        }

    async def get_health_info() -> dict[str, Any]:
        return {
            "service": settings.service_name,
            "status": "ok",
            "database_ok": await db.check_health(),
            "rabbitmq_connected": consumer.is_connected,
            "email_provider": settings.email_provider,
        }

    app = create_service_app(
        settings=settings,
        title="CloudMart Notification Service",
        description="Asynchronous RabbitMQ event consumer and transactional SMTP/AWS SES notification service.",
        lifespan=lifespan,
        readiness_check=readiness_check,
    )

    deps = build_auth_dependencies(lambda: settings)
    router = build_notification_router(
        get_write_db=db.get_write_session,
        get_dispatcher=lambda: dispatcher,
        get_health_info=get_health_info,
        require_admin=deps["require_admin"],
        require_internal_or_admin=deps["require_internal_or_admin"],
    )
    app.include_router(router, prefix="/api/notifications")
    app.include_router(router, prefix="/notifications", include_in_schema=False)

    app.state.db = db
    app.state.dispatcher = dispatcher
    app.state.settings = settings
    return app


app = create_app()
