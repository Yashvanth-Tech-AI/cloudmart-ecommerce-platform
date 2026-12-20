"""HTTP API routes for Payment Service (Mock Provider + State Machine + Transactional Outbox)."""

from __future__ import annotations

import secrets
import uuid

from fastapi import APIRouter, Depends, Header, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from ecommerce_shared.logging.logger import get_correlation_id
from ecommerce_shared.security.jwt import TokenClaims

from .models import OutboxEvent, Payment, PaymentEvent
from .schemas import (
    PaymentConfirmRequest,
    PaymentInitiateRequest,
    PaymentRefundRequest,
    PaymentResponse,
)


def _assert_can_access(user: TokenClaims | None, target_user_id: uuid.UUID) -> None:
    if user is None:
        return  # internal service call
    if user.role != "admin" and user.user_id != str(target_user_id):
        raise ForbiddenError("You do not have access to this payment record.")


def build_payment_router(
    *,
    get_write_db,
    get_optional_user,
    require_internal_or_user,
) -> APIRouter:
    router = APIRouter(tags=["Payments"])

    @router.post("/initiate", response_model=PaymentResponse, status_code=status.HTTP_201_CREATED)
    async def initiate_payment(
        body: PaymentInitiateRequest,
        idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
        actor: TokenClaims | None = Depends(require_internal_or_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> PaymentResponse:
        effective_key = idempotency_key or f"order:{body.order_id}"
        existing = await session.scalar(
            select(Payment).where(Payment.idempotency_key == effective_key)
        )
        if existing is not None:
            _assert_can_access(actor, existing.user_id)
            return PaymentResponse.model_validate(existing)

        owner_id = uuid.UUID(actor.user_id) if actor else body.user_id
        if owner_id is None:
            raise BadRequestError("user_id is required for internal payment initiation.")

        provider_ref = f"mock_pi_{secrets.token_hex(12)}"
        payment = Payment(
            order_id=body.order_id,
            user_id=owner_id,
            idempotency_key=effective_key,
            amount_cents=body.amount_cents,
            currency=body.currency.upper(),
            provider="mock_gateway",
            payment_method=body.payment_method,
            card_brand=body.card_brand,
            card_last4=body.card_last4,
            provider_reference=provider_ref,
            status="PENDING",
        )
        payment.events.append(
            PaymentEvent(
                from_status=None,
                to_status="PENDING",
                provider_payload={"provider": "mock_gateway", "provider_reference": provider_ref},
            )
        )
        session.add(payment)
        await session.commit()
        await session.refresh(payment)
        return PaymentResponse.model_validate(payment)

    @router.get("/{payment_id}", response_model=PaymentResponse)
    async def get_payment(
        payment_id: uuid.UUID,
        actor: TokenClaims | None = Depends(require_internal_or_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> PaymentResponse:
        payment = await session.get(Payment, payment_id)
        if payment is None:
            raise NotFoundError("Payment record not found.")
        _assert_can_access(actor, payment.user_id)
        return PaymentResponse.model_validate(payment)

    @router.post("/{payment_id}/confirm", response_model=PaymentResponse)
    async def confirm_payment(
        payment_id: uuid.UUID,
        body: PaymentConfirmRequest | None = None,
        actor: TokenClaims | None = Depends(require_internal_or_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> PaymentResponse:
        payment = await session.get(Payment, payment_id)
        if payment is None:
            raise NotFoundError("Payment record not found.")
        _assert_can_access(actor, payment.user_id)

        req = body or PaymentConfirmRequest()
        if payment.status == "CONFIRMED":
            return PaymentResponse.model_validate(payment)
        if payment.status != "PENDING":
            raise ConflictError(
                f"Cannot confirm payment in status '{payment.status}'.",
                code="INVALID_PAYMENT_STATE",
            )

        prev_status = payment.status
        if req.mock_outcome == "succeed":
            payment.status = "CONFIRMED"
            payment.failure_code = None
            payment.failure_message = None
            event_key = "payment.confirmed"
            provider_payload = {"mock_outcome": "succeed", "auth_code": f"AUTH-{secrets.token_hex(4).upper()}"}
        else:
            payment.status = "FAILED"
            payment.failure_code = "INSUFFICIENT_FUNDS" if req.mock_outcome == "insufficient_funds" else "CARD_DECLINED"
            payment.failure_message = (
                "Mock gateway declined: insufficient funds."
                if req.mock_outcome == "insufficient_funds"
                else "Mock gateway declined the transaction."
            )
            event_key = "payment.failed"
            provider_payload = {"mock_outcome": req.mock_outcome, "failure_code": payment.failure_code}

        payment.events.append(
            PaymentEvent(from_status=prev_status, to_status=payment.status, provider_payload=provider_payload)
        )
        session.add(
            OutboxEvent(
                aggregate_type="payment",
                aggregate_id=payment.id,
                event_type=event_key,
                routing_key=event_key,
                correlation_id=get_correlation_id() or None,
                payload={
                    "payment_id": str(payment.id),
                    "order_id": str(payment.order_id),
                    "user_id": str(payment.user_id),
                    "email": req.customer_email or (actor.email if actor else None),
                    "amount_cents": payment.amount_cents,
                    "currency": payment.currency,
                    "status": payment.status,
                    "failure_code": payment.failure_code,
                },
            )
        )
        await session.commit()
        await session.refresh(payment)
        return PaymentResponse.model_validate(payment)

    @router.post("/{payment_id}/refund", response_model=PaymentResponse)
    async def refund_payment(
        payment_id: uuid.UUID,
        body: PaymentRefundRequest | None = None,
        actor: TokenClaims | None = Depends(require_internal_or_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> PaymentResponse:
        payment = await session.get(Payment, payment_id)
        if payment is None:
            raise NotFoundError("Payment record not found.")
        _assert_can_access(actor, payment.user_id)

        if payment.status == "REFUNDED":
            return PaymentResponse.model_validate(payment)
        if payment.status not in {"CONFIRMED", "PARTIALLY_REFUNDED"}:
            raise ConflictError(
                f"Cannot refund payment in status '{payment.status}'.",
                code="INVALID_PAYMENT_STATE",
            )

        req = body or PaymentRefundRequest()
        remaining = payment.amount_cents - payment.refunded_amount_cents
        refund_amount = req.amount_cents if req.amount_cents is not None else remaining
        if refund_amount > remaining:
            raise BadRequestError(
                f"Refund amount ({refund_amount}) exceeds remaining refundable amount ({remaining}).",
                code="REFUND_EXCEEDS_AMOUNT",
            )

        prev_status = payment.status
        payment.refunded_amount_cents += refund_amount
        payment.status = "REFUNDED" if payment.refunded_amount_cents == payment.amount_cents else "PARTIALLY_REFUNDED"
        payment.events.append(
            PaymentEvent(
                from_status=prev_status,
                to_status=payment.status,
                provider_payload={"refund_amount_cents": refund_amount, "reason": req.reason},
            )
        )
        session.add(
            OutboxEvent(
                aggregate_type="payment",
                aggregate_id=payment.id,
                event_type="payment.refunded",
                routing_key="payment.refunded",
                correlation_id=get_correlation_id() or None,
                payload={
                    "payment_id": str(payment.id),
                    "order_id": str(payment.order_id),
                    "user_id": str(payment.user_id),
                    "email": req.customer_email or (actor.email if actor else None),
                    "refund_amount_cents": refund_amount,
                    "currency": payment.currency,
                    "reason": req.reason,
                },
            )
        )
        await session.commit()
        await session.refresh(payment)
        return PaymentResponse.model_validate(payment)

    return router
