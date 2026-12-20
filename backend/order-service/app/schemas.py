"""Pydantic v2 schemas for Order Service."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ShippingAddressInput(BaseModel):
    full_name: str = Field(min_length=1, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    line1: str = Field(min_length=2, max_length=255)
    line2: str | None = Field(default=None, max_length=255)
    city: str = Field(min_length=1, max_length=120)
    state: str = Field(min_length=1, max_length=120)
    postal_code: str = Field(min_length=2, max_length=32)
    country: str = Field(default="US", min_length=2, max_length=2)


class OrderItemInput(BaseModel):
    product_id: uuid.UUID
    quantity: int = Field(ge=1, le=100)


class CreateOrderRequest(BaseModel):
    address_id: uuid.UUID | None = None
    shipping_address: ShippingAddressInput | None = None
    items: list[OrderItemInput] | None = None
    payment_method: str = Field(default="mock_card", pattern="^(mock_card|mock_wallet|mock_bank)$")
    card_brand: str | None = Field(default="Visa", max_length=24)
    card_last4: str | None = Field(default="4242", pattern=r"^\d{4}$")
    mock_payment_outcome: str = Field(default="succeed", pattern="^(succeed|decline|insufficient_funds)$")
    notes: str | None = Field(default=None, max_length=500)


class CancelOrderRequest(BaseModel):
    reason: str = Field(default="customer_cancelled", max_length=255)


class AdminOrderStatusUpdateRequest(BaseModel):
    status: str = Field(pattern="^(PROCESSING|SHIPPED|DELIVERED)$")
    tracking_number: str | None = Field(default=None, max_length=120)
    reason: str | None = Field(default=None, max_length=255)


class OrderItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID
    product_sku: str
    product_name: str
    image_url: str | None = None
    unit_price_cents: int
    quantity: int
    line_total_cents: int


class OrderStatusHistoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    from_status: str | None
    to_status: str
    reason: str | None = None
    changed_by: str | None = None
    created_at: datetime


class OrderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    order_number: str
    user_id: uuid.UUID
    user_email: str
    status: str
    currency: str
    subtotal_cents: int
    tax_cents: int
    shipping_cents: int
    total_cents: int
    shipping_address: dict[str, Any]
    payment_id: uuid.UUID | None = None
    payment_status: str | None = None
    reservation_id: uuid.UUID | None = None
    tracking_number: str | None = None
    notes: str | None = None
    items: list[OrderItemResponse] = Field(default_factory=list)
    history: list[OrderStatusHistoryResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class OrderStatusResponse(BaseModel):
    order_id: uuid.UUID
    order_number: str
    status: str
    payment_status: str | None = None
    tracking_number: str | None = None
    history: list[OrderStatusHistoryResponse] = Field(default_factory=list)
    updated_at: datetime
