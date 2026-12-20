"""FastAPI entry point for Order Service (:8005) with Transactional Outbox Relay."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from sqlalchemy import select

from ecommerce_shared.common.app_factory import create_service_app
from ecommerce_shared.common.database import DatabaseManager
from ecommerce_shared.common.http_client import ResilientHttpClient
from ecommerce_shared.common.rabbitmq import RabbitMQPublisher
from ecommerce_shared.security.dependencies import build_auth_dependencies

from .config import OrderSettings, get_settings
from .models import OutboxEvent
from .routes import build_order_router
from .saga import CheckoutSagaOrchestrator

logger = logging.getLogger("order-service.outbox")


async def _relay_outbox_once(db: DatabaseManager, publisher: RabbitMQPublisher) -> int:
    if not publisher.amqp_url:
        return 0
    published = 0
    async with db.write_session_factory() as session:
        stmt = select(OutboxEvent).where(OutboxEvent.published_at.is_(None)).order_by(OutboxEvent.created_at.asc()).limit(25)
        if session.bind and session.bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update(skip_locked=True)
        events = (await session.scalars(stmt)).all()
        for ev in events:
            try:
                ok = await publisher.publish(
                    ev.routing_key,
                    ev.payload,
                    event_id=str(ev.id),
                    correlation_id=ev.correlation_id,
                )
                if ok:
                    ev.published_at = datetime.now(timezone.utc)
                    published += 1
                else:
                    ev.attempts += 1
            except Exception as exc:
                ev.attempts += 1
                ev.last_error = str(exc)[:500]
                logger.warning("Order outbox publish error for %s: %s", ev.id, exc)
        if events:
            await session.commit()
    return published


def create_app(
    settings_override: OrderSettings | None = None,
    *,
    user_client_override: ResilientHttpClient | None = None,
    product_client_override: ResilientHttpClient | None = None,
    cart_client_override: ResilientHttpClient | None = None,
    inventory_client_override: ResilientHttpClient | None = None,
    payment_client_override: ResilientHttpClient | None = None,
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
    publisher = RabbitMQPublisher(settings.rabbitmq_url, settings.rabbitmq_exchange)
    orchestrator = CheckoutSagaOrchestrator(
        settings=settings,
        user_client=user_client_override or ResilientHttpClient(settings.user_service_url),
        product_client=product_client_override or ResilientHttpClient(settings.product_service_url),
        cart_client=cart_client_override or ResilientHttpClient(settings.cart_service_url),
        inventory_client=inventory_client_override or ResilientHttpClient(settings.inventory_service_url),
        payment_client=payment_client_override or ResilientHttpClient(settings.payment_service_url),
    )

    stop_event = asyncio.Event()

    async def _outbox_loop() -> None:
        while not stop_event.is_set():
            try:
                await _relay_outbox_once(db, publisher)
            except Exception as exc:
                logger.warning("Order outbox loop error: %s", exc)
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=settings.outbox_poll_interval_seconds)
            except asyncio.TimeoutError:
                pass

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await publisher.connect()
        task = asyncio.create_task(_outbox_loop()) if settings.rabbitmq_url else None
        yield
        stop_event.set()
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        await publisher.close()
        await db.dispose()

    async def readiness_check():
        return {"database": {"ok": await db.check_health()}}

    app = create_service_app(
        settings=settings,
        title="CloudMart Order Service",
        description="Idempotent Checkout Saga orchestrator, order lifecycle, tracking, and transactional outbox.",
        lifespan=lifespan,
        readiness_check=readiness_check,
    )

    deps = build_auth_dependencies(lambda: settings)
    router = build_order_router(
        get_write_db=db.get_write_session,
        get_read_db=db.get_read_session,
        get_current_user=deps["get_current_user"],
        require_admin=deps["require_admin"],
        get_orchestrator=lambda: orchestrator,
    )
    app.include_router(router, prefix="/api/orders")
    app.include_router(router, prefix="/orders", include_in_schema=False)

    app.state.db = db
    app.state.settings = settings
    app.state.orchestrator = orchestrator
    return app


app = create_app()
