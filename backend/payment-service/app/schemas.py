"""Pydantic v2 schemas for Payment Service (PCI-safe: forbids raw PAN/CVV fields)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class PaymentInitiateRequest(BaseModel):
    # Strictly forbid unknown keys so raw card numbers or CVVs are immediately rejected (422)
    model_config = ConfigDict(extra="forbid")

    order_id: uuid.UUID
    user_id: uuid.UUID | None = None
    amount_cents: int = Field(gt=0)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    payment_method: str = Field(default="mock_card", pattern="^(mock_card|mock_wallet|mock_bank)$")
    card_brand: str | None = Field(default="Visa", max_length=24)
    card_last4: str | None = Field(default="4242", pattern=r"^\d{4}$")
    customer_email: str | None = Field(default=None, max_length=255)


class PaymentConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mock_outcome: str = Field(default="succeed", pattern="^(succeed|decline|insufficient_funds)$")
    customer_email: str | None = Field(default=None, max_length=255)


class PaymentRefundRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount_cents: int | None = Field(default=None, gt=0)
    reason: str = Field(default="customer_requested", max_length=255)
    customer_email: str | None = Field(default=None, max_length=255)


class PaymentEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    from_status: str | None
    to_status: str
    provider_payload: dict[str, Any]
    created_at: datetime


class PaymentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    order_id: uuid.UUID
    user_id: uuid.UUID
    idempotency_key: str
    amount_cents: int
    currency: str
    provider: str
    payment_method: str
    card_brand: str | None
    card_last4: str | None
    provider_reference: str | None
    status: str
    failure_code: str | None
    failure_message: str | None
    refunded_amount_cents: int
    events: list[PaymentEventResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
