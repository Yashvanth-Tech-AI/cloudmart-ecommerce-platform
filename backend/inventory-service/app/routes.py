"""HTTP API routes for Inventory Service with deterministic lock ordering & idempotency."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import BadRequestError, ConflictError, NotFoundError
from ecommerce_shared.common.rabbitmq import RabbitMQPublisher
from ecommerce_shared.security.jwt import TokenClaims

from .config import InventorySettings
from .models import InventoryAuditLog, InventoryItem, InventoryReservation
from .schemas import (
    InventoryResponse,
    InventoryUpdateRequest,
    ReleaseInventoryRequest,
    ReservationResultResponse,
    ReserveInventoryRequest,
)

logger = logging.getLogger("inventory-service.routes")


def _serialize_inventory(item: InventoryItem) -> InventoryResponse:
    available = item.quantity_available
    return InventoryResponse(
        product_id=item.product_id,
        sku=item.sku,
        quantity_on_hand=item.quantity_on_hand,
        quantity_reserved=item.quantity_reserved,
        quantity_available=available,
        reorder_threshold=item.reorder_threshold,
        in_stock=available > 0,
        is_low_stock=available <= item.reorder_threshold,
        updated_at=item.updated_at,
    )


def build_inventory_router(
    *,
    get_write_db,
    get_settings,
    get_publisher,
    require_admin,
    require_internal_or_admin,
) -> APIRouter:
    router = APIRouter(tags=["Inventory"])

    # Static paths registered BEFORE /{product_id}
    @router.get("", response_model=list[InventoryResponse])
    async def list_all_inventory(
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
    ) -> list[InventoryResponse]:
        items = (await session.scalars(select(InventoryItem).order_by(InventoryItem.sku.asc()))).all()
        return [_serialize_inventory(i) for i in items]

    @router.get("/low-stock", response_model=list[InventoryResponse])
    async def list_low_stock(
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
    ) -> list[InventoryResponse]:
        stmt = (
            select(InventoryItem)
            .where((InventoryItem.quantity_on_hand - InventoryItem.quantity_reserved) <= InventoryItem.reorder_threshold)
            .order_by((InventoryItem.quantity_on_hand - InventoryItem.quantity_reserved).asc())
        )
        items = (await session.scalars(stmt)).all()
        return [_serialize_inventory(i) for i in items]

    @router.post("/reserve", response_model=ReservationResultResponse)
    async def reserve_inventory(
        body: ReserveInventoryRequest,
        actor: TokenClaims | None = Depends(require_internal_or_admin),
        session: AsyncSession = Depends(get_write_db),
        settings: InventorySettings = Depends(get_settings),
        publisher: RabbitMQPublisher = Depends(get_publisher),
    ) -> ReservationResultResponse:
        # Idempotency check: if order_id already has active reservations, return immediately
        existing = (
            await session.scalars(
                select(InventoryReservation).where(
                    InventoryReservation.order_id == body.order_id,
                    InventoryReservation.status == "RESERVED",
                )
            )
        ).all()
        if existing:
            return ReservationResultResponse(
                reservation_id=existing[0].id,
                order_id=body.order_id,
                status="RESERVED",
                items_count=len(existing),
            )

        # Sort product_ids deterministically to prevent PostgreSQL deadlocks across concurrent orders
        requested_by_product: dict[uuid.UUID, int] = {}
        for item in body.items:
            requested_by_product[item.product_id] = requested_by_product.get(item.product_id, 0) + item.quantity
        sorted_ids = sorted(requested_by_product.keys(), key=str)

        stmt = select(InventoryItem).where(InventoryItem.product_id.in_(sorted_ids)).order_by(InventoryItem.product_id)
        if session.bind and session.bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update()

        rows = (await session.scalars(stmt)).all()
        rows_by_id = {r.product_id: r for r in rows}

        # Validate ALL items before mutating ANY row
        for pid in sorted_ids:
            inv = rows_by_id.get(pid)
            qty = requested_by_product[pid]
            if inv is None:
                raise NotFoundError(f"Inventory record not found for product {pid}.")
            if inv.quantity_available < qty:
                raise ConflictError(
                    f"Insufficient stock for SKU {inv.sku}: requested {qty}, available {inv.quantity_available}.",
                    code="INSUFFICIENT_STOCK",
                    details={"product_id": str(pid), "sku": inv.sku, "available": inv.quantity_available, "requested": qty},
                )

        expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.reservation_ttl_minutes)
        actor_label = actor.email if actor else "order-service"
        low_stock_alerts: list[dict] = []
        created_reservations: list[InventoryReservation] = []

        for pid in sorted_ids:
            inv = rows_by_id[pid]
            qty = requested_by_product[pid]
            inv.quantity_reserved += qty
            inv.version += 1
            res = InventoryReservation(
                order_id=body.order_id,
                product_id=pid,
                quantity=qty,
                status="RESERVED",
                expires_at=expires_at,
            )
            session.add(res)
            created_reservations.append(res)
            session.add(
                InventoryAuditLog(
                    product_id=pid,
                    order_id=body.order_id,
                    action="RESERVE",
                    delta_on_hand=0,
                    delta_reserved=qty,
                    actor=actor_label,
                    reason="checkout_reservation",
                )
            )
            if inv.quantity_available <= inv.reorder_threshold:
                low_stock_alerts.append(
                    {
                        "product_id": str(inv.product_id),
                        "sku": inv.sku,
                        "quantity_available": inv.quantity_available,
                        "reorder_threshold": inv.reorder_threshold,
                    }
                )

        await session.commit()

        for alert in low_stock_alerts:
            try:
                await publisher.publish("inventory.low_stock", alert)
            except Exception as exc:
                logger.warning("Failed to publish inventory.low_stock: %s", exc)

        return ReservationResultResponse(
            reservation_id=created_reservations[0].id,
            order_id=body.order_id,
            status="RESERVED",
            items_count=len(created_reservations),
        )

    @router.post("/release", response_model=ReservationResultResponse)
    async def release_inventory(
        body: ReleaseInventoryRequest,
        actor: TokenClaims | None = Depends(require_internal_or_admin),
        session: AsyncSession = Depends(get_write_db),
        publisher: RabbitMQPublisher = Depends(get_publisher),
    ) -> ReservationResultResponse:
        reservations = (
            await session.scalars(
                select(InventoryReservation)
                .where(InventoryReservation.order_id == body.order_id)
                .order_by(InventoryReservation.product_id)
            )
        ).all()
        if not reservations:
            return ReservationResultResponse(
                reservation_id=uuid.uuid4(),
                order_id=body.order_id,
                status="RELEASED",
                items_count=0,
            )

        active_res = [r for r in reservations if r.status == "RESERVED"]
        if not active_res:
            # Already released (idempotent)
            return ReservationResultResponse(
                reservation_id=reservations[0].id,
                order_id=body.order_id,
                status="RELEASED",
                items_count=len(reservations),
            )

        pids = sorted({r.product_id for r in active_res}, key=str)
        stmt = select(InventoryItem).where(InventoryItem.product_id.in_(pids)).order_by(InventoryItem.product_id)
        if session.bind and session.bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update()
        items_by_id = {i.product_id: i for i in (await session.scalars(stmt)).all()}

        actor_label = actor.email if actor else "order-service"
        for res in active_res:
            inv = items_by_id.get(res.product_id)
            if inv is not None:
                inv.quantity_reserved = max(0, inv.quantity_reserved - res.quantity)
                inv.version += 1
            res.status = "RELEASED"
            session.add(
                InventoryAuditLog(
                    product_id=res.product_id,
                    order_id=body.order_id,
                    action="RELEASE",
                    delta_on_hand=0,
                    delta_reserved=-res.quantity,
                    actor=actor_label,
                    reason=body.reason,
                )
            )

        await session.commit()
        try:
            await publisher.publish("inventory.released", {"order_id": str(body.order_id), "items_count": len(active_res)})
        except Exception as exc:
            logger.warning("Failed to publish inventory.released: %s", exc)

        return ReservationResultResponse(
            reservation_id=active_res[0].id,
            order_id=body.order_id,
            status="RELEASED",
            items_count=len(active_res),
        )

    @router.get("/{product_id}", response_model=InventoryResponse)
    async def get_inventory(
        product_id: uuid.UUID,
        session: AsyncSession = Depends(get_write_db),
    ) -> InventoryResponse:
        item = await session.get(InventoryItem, product_id)
        if item is None:
            raise NotFoundError("Inventory record not found for product.")
        return _serialize_inventory(item)

    @router.put("/{product_id}", response_model=InventoryResponse)
    async def upsert_inventory(
        product_id: uuid.UUID,
        body: InventoryUpdateRequest,
        admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
        publisher: RabbitMQPublisher = Depends(get_publisher),
    ) -> InventoryResponse:
        item = await session.get(InventoryItem, product_id)
        if item is None:
            item = InventoryItem(
                product_id=product_id,
                sku=body.sku.strip(),
                quantity_on_hand=body.quantity_on_hand,
                quantity_reserved=0,
                reorder_threshold=body.reorder_threshold,
            )
            delta = body.quantity_on_hand
            session.add(item)
        else:
            if body.quantity_on_hand < item.quantity_reserved:
                raise BadRequestError(
                    f"Cannot set on-hand stock ({body.quantity_on_hand}) below currently reserved ({item.quantity_reserved}).",
                    code="BELOW_RESERVED_STOCK",
                )
            delta = body.quantity_on_hand - item.quantity_on_hand
            item.sku = body.sku.strip()
            item.quantity_on_hand = body.quantity_on_hand
            item.reorder_threshold = body.reorder_threshold
            item.version += 1

        session.add(
            InventoryAuditLog(
                product_id=product_id,
                action="ADJUST",
                delta_on_hand=delta,
                delta_reserved=0,
                actor=admin.email,
                reason=body.reason,
            )
        )
        await session.commit()
        await session.refresh(item)

        if item.quantity_available <= item.reorder_threshold:
            try:
                await publisher.publish(
                    "inventory.low_stock",
                    {
                        "product_id": str(item.product_id),
                        "sku": item.sku,
                        "quantity_available": item.quantity_available,
                        "reorder_threshold": item.reorder_threshold,
                    },
                )
            except Exception as exc:
                logger.warning("Failed to publish inventory.low_stock: %s", exc)

        return _serialize_inventory(item)

    return router
