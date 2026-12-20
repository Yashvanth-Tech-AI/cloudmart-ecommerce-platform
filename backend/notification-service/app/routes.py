"""HTTP API routes for Notification Service."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.security.jwt import TokenClaims

from .dispatcher import NotificationDispatcher
from .models import Notification
from .schemas import DomainEventRequest, NotificationResponse, SendEmailRequest


def build_notification_router(
    *,
    get_write_db,
    get_dispatcher,
    get_health_info,
    require_admin,
    require_internal_or_admin,
) -> APIRouter:
    router = APIRouter(tags=["Notifications"])

    @router.get("/health")
    async def notification_health(info: dict[str, Any] = Depends(get_health_info)) -> dict[str, Any]:
        return info

    @router.post("/email", response_model=NotificationResponse, status_code=status.HTTP_202_ACCEPTED)
    async def send_email(
        body: SendEmailRequest,
        _actor: TokenClaims | None = Depends(require_internal_or_admin),
        session: AsyncSession = Depends(get_write_db),
        dispatcher: NotificationDispatcher = Depends(get_dispatcher),
    ) -> NotificationResponse:
        row = await dispatcher.send_direct_email(
            session,
            recipient=str(body.recipient),
            subject=body.subject,
            template_name=body.template_name,
            body_text=body.body_text,
            body_html=body.body_html,
            metadata=body.metadata,
        )
        return NotificationResponse.model_validate(row)

    @router.post("/events", status_code=status.HTTP_202_ACCEPTED)
    async def ingest_event(
        body: DomainEventRequest,
        _actor: TokenClaims | None = Depends(require_internal_or_admin),
        session: AsyncSession = Depends(get_write_db),
        dispatcher: NotificationDispatcher = Depends(get_dispatcher),
    ) -> dict[str, Any]:
        row = await dispatcher.process_domain_event(session, body.model_dump(mode="json"))
        return {
            "accepted": True,
            "event_id": str(body.event_id),
            "notification_id": str(row.id) if row else None,
            "status": row.status if row else "DEDUPLICATED_OR_IGNORED",
        }

    @router.get("", response_model=list[NotificationResponse])
    async def list_notifications(
        limit: int = Query(default=50, ge=1, le=200),
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
    ) -> list[NotificationResponse]:
        rows = (
            await session.scalars(select(Notification).order_by(desc(Notification.created_at)).limit(limit))
        ).all()
        return [NotificationResponse.model_validate(r) for r in rows]

    return router
