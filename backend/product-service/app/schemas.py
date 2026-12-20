"""Pydantic v2 schemas for Product Service."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, computed_field


class CategoryCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    slug: str | None = Field(default=None, max_length=140)
    description: str | None = None
    image_url: str | None = None


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    description: str | None = None
    image_url: str | None = None
    is_active: bool
    product_count: int = 0


class ProductImageInput(BaseModel):
    url: str = Field(min_length=4, max_length=2048)
    alt_text: str | None = Field(default=None, max_length=255)
    sort_order: int = 0
    is_primary: bool = False


class ProductImageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    url: str
    alt_text: str | None = None
    sort_order: int
    is_primary: bool


class ProductCreateRequest(BaseModel):
    sku: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=2, max_length=255)
    slug: str | None = Field(default=None, max_length=255)
    short_description: str | None = Field(default=None, max_length=500)
    description: str = ""
    category_id: uuid.UUID
    price_cents: int = Field(ge=0)
    compare_at_price_cents: int | None = Field(default=None, ge=0)
    currency: str = Field(default="USD", min_length=3, max_length=3)
    brand: str | None = Field(default=None, max_length=120)
    is_featured: bool = False
    attributes: dict[str, Any] = Field(default_factory=dict)
    images: list[ProductImageInput] = Field(default_factory=list)


class ProductUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=255)
    short_description: str | None = Field(default=None, max_length=500)
    description: str | None = None
    category_id: uuid.UUID | None = None
    price_cents: int | None = Field(default=None, ge=0)
    compare_at_price_cents: int | None = Field(default=None, ge=0)
    brand: str | None = Field(default=None, max_length=120)
    is_featured: bool | None = None
    is_active: bool | None = None
    attributes: dict[str, Any] | None = None
    images: list[ProductImageInput] | None = None


class ProductResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    sku: str
    name: str
    slug: str
    short_description: str | None = None
    description: str
    category_id: uuid.UUID
    category_name: str | None = None
    category_slug: str | None = None
    price_cents: int
    compare_at_price_cents: int | None = None
    currency: str
    brand: str | None = None
    rating_avg: float = 0.0
    rating_count: int = 0
    is_featured: bool
    is_active: bool
    attributes: dict[str, Any] = Field(default_factory=dict)
    images: list[ProductImageResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    @computed_field
    @property
    def price(self) -> float:
        return round(self.price_cents / 100.0, 2)


class ProductListResponse(BaseModel):
    items: list[ProductResponse]
    total: int
    page: int
    page_size: int
    pages: int
