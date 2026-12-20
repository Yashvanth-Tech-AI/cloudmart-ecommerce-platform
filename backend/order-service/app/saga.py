"""Checkout Saga Orchestrator with Idempotency, Compensating Releases & Transactional Outbox."""

from __future__ import annotations

import hashlib
import json
import logging
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import (
    BadRequestError,
    ConflictError,
    NotFoundError,
    PaymentRequiredError,
    ServiceUnavailableError,
)
from ecommerce_shared.common.http_client import ResilientHttpClient
from ecommerce_shared.logging.logger import get_correlation_id
from ecommerce_shared.security.jwt import TokenClaims

from .config import OrderSettings
from .models import IdempotencyKey, Order, OrderItem, OrderStatusHistory, OutboxEvent
from .schemas import CreateOrderRequest, OrderResponse

logger = logging.getLogger("order-service.saga")


def _generate_order_number() -> str:
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    return f"CM-{today}-{secrets.token_hex(3).upper()}"


def _hash_request(body: CreateOrderRequest) -> str:
    raw = json.dumps(body.model_dump(mode="json"), sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class CheckoutSagaOrchestrator:
    def __init__(
        self,
        settings: OrderSettings,
        *,
        user_client: ResilientHttpClient,
        product_client: ResilientHttpClient,
        cart_client: ResilientHttpClient,
        inventory_client: ResilientHttpClient,
        payment_client: ResilientHttpClient,
    ) -> None:
        self.settings = settings
        self.user_client = user_client
        self.product_client = product_client
        self.cart_client = cart_client
        self.inventory_client = inventory_client
        self.payment_client = payment_client

    def _internal_headers(self) -> dict[str, str]:
        return {"X-Internal-Service-Token": self.settings.internal_service_token}

    async def _resolve_shipping_address(
        self, body: CreateOrderRequest, auth_header: str
    ) -> dict[str, Any]:
        if body.shipping_address is not None:
            return body.shipping_address.model_dump(mode="json")
        if body.address_id is None:
            raise BadRequestError("Either shipping_address or address_id must be provided.", code="ADDRESS_REQUIRED")

        resp = await self.user_client.request(
            "GET", "/addresses", headers={"Authorization": auth_header}
        )
        if resp.status_code != 200:
            raise ServiceUnavailableError("Unable to retrieve saved shipping addresses from User Service.")
        addresses = resp.json()
        match = next((a for a in addresses if str(a.get("id")) == str(body.address_id)), None)
        if match is None:
            raise NotFoundError("Selected shipping address was not found.")
        return {
            "full_name": match["full_name"],
            "phone": match.get("phone"),
            "line1": match["line1"],
            "line2": match.get("line2"),
            "city": match["city"],
            "state": match["state"],
            "postal_code": match["postal_code"],
            "country": match.get("country", "US"),
        }

    async def _resolve_line_items(
        self, body: CreateOrderRequest, auth_header: str
    ) -> tuple[list[dict[str, Any]], bool]:
        """Returns authoritative product snapshots + whether cart should be cleared after checkout."""
        used_cart = False
        raw_items: list[tuple[uuid.UUID, int]] = []

        if body.items:
            raw_items = [(i.product_id, i.quantity) for i in body.items]
        else:
            used_cart = True
            cart_resp = await self.cart_client.request("GET", "", headers={"Authorization": auth_header})
            if cart_resp.status_code != 200:
                raise ServiceUnavailableError("Unable to load shopping cart from Cart Service.")
            cart_data = cart_resp.json()
            cart_items = cart_data.get("items") or []
            if not cart_items:
                raise BadRequestError("Your shopping cart is empty.", code="EMPTY_CART")
            raw_items = [(uuid.UUID(ci["product_id"]), int(ci["quantity"])) for ci in cart_items]

        # Always fetch authoritative product prices & titles directly from Product Service
        snapshots: list[dict[str, Any]] = []
        for pid, qty in raw_items:
            prod_resp = await self.product_client.request("GET", f"/{pid}")
            if prod_resp.status_code == 404:
                raise NotFoundError(f"Product {pid} is no longer available.")
            if prod_resp.status_code != 200:
                raise ServiceUnavailableError("Unable to verify product pricing with Product Service.")
            prod = prod_resp.json()
            images = prod.get("images") or []
            primary_img = next((img["url"] for img in images if img.get("is_primary")), None) or (
                images[0]["url"] if images else None
            )
            unit_price = int(prod["price_cents"])
            snapshots.append(
                {
                    "product_id": pid,
                    "product_sku": str(prod["sku"]),
                    "product_name": str(prod["name"]),
                    "image_url": primary_img,
                    "unit_price_cents": unit_price,
                    "quantity": qty,
                    "line_total_cents": unit_price * qty,
                }
            )
        return snapshots, used_cart

    async def _compensate_release_inventory(self, order_id: uuid.UUID, reason: str) -> None:
        try:
            await self.inventory_client.request(
                "POST",
                "/release",
                headers=self._internal_headers(),
                json={"order_id": str(order_id), "reason": reason},
                idempotent=True,
            )
        except Exception as exc:
            logger.error("CRITICAL: Failed compensating inventory release for order %s: %s", order_id, exc)

    async def execute_checkout(
        self,
        session: AsyncSession,
        *,
        user: TokenClaims,
        auth_header: str,
        body: CreateOrderRequest,
        idempotency_key: str,
    ) -> tuple[int, dict[str, Any]]:
        user_id = uuid.UUID(user.user_id)
        req_hash = _hash_request(body)

        # 1. Check Idempotency Key
        existing_idem = await session.scalar(
            select(IdempotencyKey).where(
                IdempotencyKey.user_id == user_id,
                IdempotencyKey.idempotency_key == idempotency_key,
            )
        )
        if existing_idem is not None:
            if existing_idem.request_hash != req_hash:
                raise ConflictError(
                    "Idempotency-Key was already used with a different checkout payload.",
                    code="IDEMPOTENCY_CONFLICT",
                )
            if existing_idem.response_body is not None and existing_idem.response_status is not None:
                return existing_idem.response_status, existing_idem.response_body
            raise ConflictError("Checkout with this Idempotency-Key is currently in progress.", code="CHECKOUT_IN_PROGRESS")

        idem_row = IdempotencyKey(
            user_id=user_id,
            idempotency_key=idempotency_key,
            request_hash=req_hash,
        )
        session.add(idem_row)
        await session.flush()

        # 2. Resolve shipping address & authoritative items
        shipping_address = await self._resolve_shipping_address(body, auth_header)
        snapshots, used_cart = await self._resolve_line_items(body, auth_header)

        subtotal_cents = sum(s["line_total_cents"] for s in snapshots)
        tax_cents = round(subtotal_cents * self.settings.tax_rate)
        shipping_cents = (
            0
            if subtotal_cents >= self.settings.free_shipping_threshold_cents
            else self.settings.flat_shipping_cents
        )
        total_cents = subtotal_cents + tax_cents + shipping_cents

        # 3. Create initial Order (PENDING_INVENTORY)
        order = Order(
            order_number=_generate_order_number(),
            user_id=user_id,
            user_email=user.email,
            status="PENDING_INVENTORY",
            currency="USD",
            subtotal_cents=subtotal_cents,
            tax_cents=tax_cents,
            shipping_cents=shipping_cents,
            total_cents=total_cents,
            shipping_address=shipping_address,
            notes=body.notes,
        )
        for s in snapshots:
            order.items.append(OrderItem(**s))
        order.history.append(
            OrderStatusHistory(
                from_status=None,
                to_status="PENDING_INVENTORY",
                reason="Checkout initiated",
                changed_by=user.email,
            )
        )
        session.add(order)
        await session.flush()
        idem_row.order_id = order.id
        await session.commit()
        await session.refresh(order)

        # 4. Saga Step A: Reserve Inventory
        inv_resp = await self.inventory_client.request(
            "POST",
            "/reserve",
            headers=self._internal_headers(),
            json={
                "order_id": str(order.id),
                "items": [{"product_id": str(s["product_id"]), "quantity": s["quantity"]} for s in snapshots],
            },
            idempotent=True,
        )
        if inv_resp.status_code != 200:
            err_msg = "Insufficient inventory to fulfill order."
            try:
                err_msg = inv_resp.json().get("error", {}).get("message", err_msg)
            except Exception:
                pass
            order.status = "FAILED"
            order.history.append(
                OrderStatusHistory(
                    from_status="PENDING_INVENTORY",
                    to_status="FAILED",
                    reason=err_msg,
                    changed_by="saga-orchestrator",
                )
            )
            await session.commit()
            raise ConflictError(err_msg, code="INSUFFICIENT_STOCK", details={"order_id": str(order.id)})

        res_data = inv_resp.json()
        order.reservation_id = uuid.UUID(res_data["reservation_id"])
        order.status = "PENDING_PAYMENT"
        order.history.append(
            OrderStatusHistory(
                from_status="PENDING_INVENTORY",
                to_status="PENDING_PAYMENT",
                reason="Inventory reserved",
                changed_by="saga-orchestrator",
            )
        )
        await session.commit()

        # 5. Saga Step B: Initiate & Confirm Payment (with automatic inventory compensation on failure)
        try:
            init_resp = await self.payment_client.request(
                "POST",
                "/initiate",
                headers={**self._internal_headers(), "Idempotency-Key": f"pay:{order.id}"},
                json={
                    "order_id": str(order.id),
                    "user_id": str(user_id),
                    "amount_cents": total_cents,
                    "currency": "USD",
                    "payment_method": body.payment_method,
                    "card_brand": body.card_brand,
                    "card_last4": body.card_last4,
                    "customer_email": user.email,
                },
                idempotent=True,
            )
            if init_resp.status_code not in (200, 201):
                raise ServiceUnavailableError("Payment initiation failed.")
            payment_data = init_resp.json()
            payment_id = uuid.UUID(payment_data["id"])
            order.payment_id = payment_id
            order.payment_status = payment_data["status"]

            confirm_resp = await self.payment_client.request(
                "POST",
                f"/{payment_id}/confirm",
                headers=self._internal_headers(),
                json={
                    "mock_outcome": body.mock_payment_outcome,
                    "customer_email": user.email,
                },
                idempotent=True,
            )
            if confirm_resp.status_code != 200:
                raise ServiceUnavailableError("Payment confirmation failed.")
            confirmed_data = confirm_resp.json()
            order.payment_status = confirmed_data["status"]
        except Exception as exc:
            await self._compensate_release_inventory(order.id, f"payment_service_error: {type(exc).__name__}")
            order.status = "PAYMENT_FAILED"
            order.history.append(
                OrderStatusHistory(
                    from_status="PENDING_PAYMENT",
                    to_status="PAYMENT_FAILED",
                    reason=f"Payment processing error; inventory released: {exc}",
                    changed_by="saga-orchestrator",
                )
            )
            await session.commit()
            raise ServiceUnavailableError("Payment processing failed; reserved inventory has been released.") from exc

        if order.payment_status != "CONFIRMED":
            # Compensating action: release reserved inventory immediately
            await self._compensate_release_inventory(order.id, "payment_declined")
            fail_reason = confirmed_data.get("failure_message") or "Payment declined by provider."
            order.status = "PAYMENT_FAILED"
            order.history.append(
                OrderStatusHistory(
                    from_status="PENDING_PAYMENT",
                    to_status="PAYMENT_FAILED",
                    reason=f"{fail_reason} Inventory released.",
                    changed_by="saga-orchestrator",
                )
            )
            session.add(
                OutboxEvent(
                    aggregate_type="order",
                    aggregate_id=order.id,
                    event_type="order.failed",
                    routing_key="order.failed",
                    correlation_id=get_correlation_id() or None,
                    payload={
                        "order_id": str(order.id),
                        "order_number": order.order_number,
                        "user_id": str(order.user_id),
                        "email": order.user_email,
                        "reason": fail_reason,
                    },
                )
            )
            await session.commit()
            raise PaymentRequiredError(
                fail_reason,
                code=confirmed_data.get("failure_code") or "PAYMENT_DECLINED",
                details={"order_id": str(order.id), "payment_id": str(order.payment_id)},
            )

        # 6. Payment succeeded -> Confirm Order + Transactional Outbox in ONE local DB transaction
        order.status = "CONFIRMED"
        order.history.append(
            OrderStatusHistory(
                from_status="PENDING_PAYMENT",
                to_status="CONFIRMED",
                reason="Payment confirmed",
                changed_by="saga-orchestrator",
            )
        )
        session.add(
            OutboxEvent(
                aggregate_type="order",
                aggregate_id=order.id,
                event_type="order.confirmed",
                routing_key="order.confirmed",
                correlation_id=get_correlation_id() or None,
                payload={
                    "order_id": str(order.id),
                    "order_number": order.order_number,
                    "user_id": str(order.user_id),
                    "email": order.user_email,
                    "total_cents": order.total_cents,
                    "currency": order.currency,
                    "items_count": len(order.items),
                },
            )
        )
        await session.flush()
        await session.refresh(order)
        serialized = OrderResponse.model_validate(order).model_dump(mode="json")
        idem_row.response_status = 201
        idem_row.response_body = serialized
        await session.commit()

        # 7. Best-effort clear shopping cart (non-fatal if Cart Service is slow)
        if used_cart:
            try:
                await self.cart_client.request("DELETE", "", headers={"Authorization": auth_header})
            except Exception as exc:
                logger.warning("Best-effort cart clear failed for user %s: %s", user_id, exc)

        return 201, serialized

    async def cancel_order(
        self,
        session: AsyncSession,
        *,
        order: Order,
        actor: TokenClaims,
        reason: str,
    ) -> Order:
        if order.status in {"SHIPPED", "DELIVERED", "CANCELLED"}:
            raise ConflictError(
                f"Order in status '{order.status}' cannot be cancelled.",
                code="ORDER_NOT_CANCELLABLE",
            )

        prev_status = order.status
        await self._compensate_release_inventory(order.id, f"order_cancelled: {reason}")

        if order.payment_id and order.payment_status == "CONFIRMED":
            try:
                ref_resp = await self.payment_client.request(
                    "POST",
                    f"/{order.payment_id}/refund",
                    headers=self._internal_headers(),
                    json={"reason": reason, "customer_email": order.user_email},
                    idempotent=True,
                )
                if ref_resp.status_code == 200:
                    order.payment_status = ref_resp.json().get("status", "REFUNDED")
            except Exception as exc:
                logger.error("Refund call failed during cancellation of order %s: %s", order.id, exc)

        order.status = "CANCELLED"
        order.history.append(
            OrderStatusHistory(
                from_status=prev_status,
                to_status="CANCELLED",
                reason=reason,
                changed_by=actor.email,
            )
        )
        session.add(
            OutboxEvent(
                aggregate_type="order",
                aggregate_id=order.id,
                event_type="order.cancelled",
                routing_key="order.cancelled",
                correlation_id=get_correlation_id() or None,
                payload={
                    "order_id": str(order.id),
                    "order_number": order.order_number,
                    "user_id": str(order.user_id),
                    "email": order.user_email,
                    "reason": reason,
                },
            )
        )
        await session.commit()
        await session.refresh(order)
        return order
