"""FastAPI entry point for User Service (:8002)."""

from __future__ import annotations

import logging
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI

from ecommerce_shared.common.app_factory import create_service_app
from ecommerce_shared.common.database import DatabaseManager
from ecommerce_shared.common.rabbitmq import RabbitMQConsumer
from ecommerce_shared.security.dependencies import build_auth_dependencies

from .config import UserSettings, get_settings
from .models import ProcessedEvent, UserProfile
from .routes import build_user_router

logger = logging.getLogger("user-service.events")


def create_app(settings_override: UserSettings | None = None) -> FastAPI:
    settings = settings_override or get_settings()
    db = DatabaseManager(
        write_url=settings.database_url,
        read_url=settings.database_read_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_recycle=settings.db_pool_recycle,
        echo=settings.db_echo,
    )
    consumer = RabbitMQConsumer(
        settings.rabbitmq_url,
        exchange_name=settings.rabbitmq_exchange,
        queue_name="user.registration.q",
        binding_keys=["auth.user.registered"],
        prefetch_count=settings.rabbitmq_prefetch_count,
    )

    async def handle_registration_event(event: dict[str, Any]) -> None:
        event_id = uuid.UUID(event["event_id"])
        data = event.get("data", {})
        user_id = uuid.UUID(data["user_id"])
        email = str(data["email"]).strip().lower()

        async with db.write_session_factory() as session:
            existing_event = await session.get(ProcessedEvent, event_id)
            if existing_event is not None:
                return
            profile = await session.get(UserProfile, user_id)
            if profile is None:
                session.add(
                    UserProfile(
                        user_id=user_id,
                        email=email,
                        first_name=str(data.get("first_name", "")),
                        last_name=str(data.get("last_name", "")),
                    )
                )
            session.add(ProcessedEvent(event_id=event_id, event_type=event.get("event_type", "auth.user.registered")))
            await session.commit()
            logger.info("Provisioned user profile for %s via event %s", user_id, event_id)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await consumer.start(handle_registration_event)
        yield
        await consumer.close()
        await db.dispose()

    async def readiness_check():
        db_ok = await db.check_health()
        return {"database": {"ok": db_ok}}

    app = create_service_app(
        settings=settings,
        title="CloudMart User Service",
        description="Customer profiles, contact details, and shipping address management.",
        lifespan=lifespan,
        readiness_check=readiness_check,
    )

    deps = build_auth_dependencies(lambda: settings)
    router = build_user_router(
        get_write_db=db.get_write_session,
        get_current_user=deps["get_current_user"],
    )
    app.include_router(router, prefix="/api/users")
    app.include_router(router, prefix="/users", include_in_schema=False)

    app.state.db = db
    app.state.settings = settings
    app.state.handle_registration_event = handle_registration_event
    return app


app = create_app()
