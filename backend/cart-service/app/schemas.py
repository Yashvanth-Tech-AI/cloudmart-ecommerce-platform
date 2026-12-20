"""Pydantic v2 schemas for Cart Service."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class AddCartItemRequest(BaseModel):
    product_id: uuid.UUID
    quantity: int = Field(default=1, ge=1, le=100)


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(ge=0, le=100)


class CartItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID
    product_name: str
    product_sku: str
    image_url: str | None = None
    unit_price_cents: int
    quantity: int
    line_total_cents: int


class CartResponse(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    currency: str
    items: list[CartItemResponse]
    item_count: int
    subtotal_cents: int
    tax_cents: int
    shipping_cents: int
    total_cents: int
    updated_at: datetime
