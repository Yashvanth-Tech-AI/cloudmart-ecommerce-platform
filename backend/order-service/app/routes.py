"""HTTP API routes for Order Service."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Header, Query, status
from fastapi.responses import JSONResponse
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import ConflictError, ForbiddenError, NotFoundError
from ecommerce_shared.logging.logger import get_correlation_id
from ecommerce_shared.security.jwt import TokenClaims

from .models import Order, OrderStatusHistory, OutboxEvent
from .saga import CheckoutSagaOrchestrator
from .schemas import (
    AdminOrderStatusUpdateRequest,
    CancelOrderRequest,
    CreateOrderRequest,
    OrderResponse,
    OrderStatusHistoryResponse,
    OrderStatusResponse,
)

ALLOWED_ADMIN_TRANSITIONS = {
    "CONFIRMED": {"PROCESSING", "SHIPPED"},
    "PROCESSING": {"SHIPPED"},
    "SHIPPED": {"DELIVERED"},
}


def _assert_order_access(user: TokenClaims, order: Order) -> None:
    if user.role != "admin" and str(order.user_id) != user.user_id:
        raise ForbiddenError("You do not have permission to access this order.")


def build_order_router(
    *,
    get_write_db,
    get_read_db,
    get_current_user,
    require_admin,
    get_orchestrator,
) -> APIRouter:
    router = APIRouter(tags=["Orders & Checkout"])

    @router.post("", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
    async def create_order(
        body: CreateOrderRequest,
        authorization: str = Header(alias="Authorization"),
        idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
        orchestrator: CheckoutSagaOrchestrator = Depends(get_orchestrator),
    ) -> JSONResponse:
        key = idempotency_key or str(uuid.uuid4())
        resp_status, payload = await orchestrator.execute_checkout(
            session,
            user=current_user,
            auth_header=authorization,
            body=body,
            idempotency_key=key,
        )
        return JSONResponse(status_code=resp_status, content=payload)

    @router.get("", response_model=list[OrderResponse])
    async def list_orders(
        all_orders: bool = Query(default=False, alias="all"),
        order_status: str | None = Query(default=None, alias="status"),
        limit: int = Query(default=50, ge=1, le=200),
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_read_db),
    ) -> list[OrderResponse]:
        stmt = select(Order).order_by(desc(Order.created_at)).limit(limit)
        if not (all_orders and current_user.role == "admin"):
            stmt = stmt.where(Order.user_id == uuid.UUID(current_user.user_id))
        if order_status:
            stmt = stmt.where(Order.status == order_status.upper())
        orders = (await session.scalars(stmt)).unique().all()
        return [OrderResponse.model_validate(o) for o in orders]

    @router.get("/{order_id}", response_model=OrderResponse)
    async def get_order(
        order_id: uuid.UUID,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> OrderResponse:
        order = await session.get(Order, order_id)
        if order is None:
            raise NotFoundError("Order not found.")
        _assert_order_access(current_user, order)
        return OrderResponse.model_validate(order)

    @router.post("/{order_id}/cancel", response_model=OrderResponse)
    async def cancel_order(
        order_id: uuid.UUID,
        body: CancelOrderRequest | None = None,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
        orchestrator: CheckoutSagaOrchestrator = Depends(get_orchestrator),
    ) -> OrderResponse:
        order = await session.get(Order, order_id)
        if order is None:
            raise NotFoundError("Order not found.")
        _assert_order_access(current_user, order)
        updated = await orchestrator.cancel_order(
            session,
            order=order,
            actor=current_user,
            reason=body.reason if body else "customer_cancelled",
        )
        return OrderResponse.model_validate(updated)

    @router.get("/{order_id}/status", response_model=OrderStatusResponse)
    async def get_order_status(
        order_id: uuid.UUID,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> OrderStatusResponse:
        order = await session.get(Order, order_id)
        if order is None:
            raise NotFoundError("Order not found.")
        _assert_order_access(current_user, order)
        return OrderStatusResponse(
            order_id=order.id,
            order_number=order.order_number,
            status=order.status,
            payment_status=order.payment_status,
            tracking_number=order.tracking_number,
            history=[OrderStatusHistoryResponse.model_validate(h) for h in order.history],
            updated_at=order.updated_at,
        )

    @router.patch("/{order_id}/status", response_model=OrderResponse)
    async def admin_update_order_status(
        order_id: uuid.UUID,
        body: AdminOrderStatusUpdateRequest,
        admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
    ) -> OrderResponse:
        order = await session.get(Order, order_id)
        if order is None:
            raise NotFoundError("Order not found.")

        allowed = ALLOWED_ADMIN_TRANSITIONS.get(order.status, set())
        if body.status not in allowed:
            raise ConflictError(
                f"Cannot transition order from '{order.status}' to '{body.status}'.",
                code="INVALID_ORDER_TRANSITION",
            )

        prev_status = order.status
        order.status = body.status
        if body.tracking_number:
            order.tracking_number = body.tracking_number
        order.history.append(
            OrderStatusHistory(
                from_status=prev_status,
                to_status=body.status,
                reason=body.reason or f"Updated to {body.status}",
                changed_by=admin.email,
            )
        )
        if body.status == "SHIPPED":
            session.add(
                OutboxEvent(
                    aggregate_type="order",
                    aggregate_id=order.id,
                    event_type="order.shipped",
                    routing_key="order.shipped",
                    correlation_id=get_correlation_id() or None,
                    payload={
                        "order_id": str(order.id),
                        "order_number": order.order_number,
                        "email": order.user_email,
                        "tracking_number": order.tracking_number or "TRACK-PENDING",
                    },
                )
            )
        await session.commit()
        await session.refresh(order)
        return OrderResponse.model_validate(order)

    return router
