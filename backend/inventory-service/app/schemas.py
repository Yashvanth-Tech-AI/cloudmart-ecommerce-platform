"""Pydantic v2 schemas for Inventory Service."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class InventoryResponse(BaseModel):
    product_id: uuid.UUID
    sku: str
    quantity_on_hand: int
    quantity_reserved: int
    quantity_available: int
    reorder_threshold: int
    in_stock: bool
    is_low_stock: bool
    updated_at: datetime


class InventoryUpdateRequest(BaseModel):
    sku: str = Field(min_length=2, max_length=64)
    quantity_on_hand: int = Field(ge=0, le=1_000_000)
    reorder_threshold: int = Field(default=10, ge=0, le=100_000)
    reason: str | None = Field(default="manual_adjustment", max_length=255)


class ReserveItemInput(BaseModel):
    product_id: uuid.UUID
    quantity: int = Field(ge=1, le=1000)


class ReserveInventoryRequest(BaseModel):
    order_id: uuid.UUID
    items: list[ReserveItemInput] = Field(min_length=1)


class ReleaseInventoryRequest(BaseModel):
    order_id: uuid.UUID
    reason: str = Field(default="order_cancelled_or_failed", max_length=255)


class ReservationResultResponse(BaseModel):
    reservation_id: uuid.UUID
    order_id: uuid.UUID
    status: str
    items_count: int
