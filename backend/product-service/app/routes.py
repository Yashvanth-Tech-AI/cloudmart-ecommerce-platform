"""HTTP API routes for Product Service (Catalog, Categories, Search, Redis Cache)."""

from __future__ import annotations

import logging
import math
import re
import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import asc, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import ConflictError, NotFoundError
from ecommerce_shared.common.rabbitmq import RabbitMQPublisher
from ecommerce_shared.security.jwt import TokenClaims

from .cache import ProductCache
from .models import Category, Product, ProductImage
from .schemas import (
    CategoryCreateRequest,
    CategoryResponse,
    ProductCreateRequest,
    ProductImageResponse,
    ProductListResponse,
    ProductResponse,
    ProductUpdateRequest,
)

logger = logging.getLogger("product-service.routes")


def _slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower()).strip("-")
    return cleaned or str(uuid.uuid4())[:8]


def _serialize_product(p: Product) -> ProductResponse:
    return ProductResponse(
        id=p.id,
        sku=p.sku,
        name=p.name,
        slug=p.slug,
        short_description=p.short_description,
        description=p.description,
        category_id=p.category_id,
        category_name=p.category.name if p.category else None,
        category_slug=p.category.slug if p.category else None,
        price_cents=p.price_cents,
        compare_at_price_cents=p.compare_at_price_cents,
        currency=p.currency,
        brand=p.brand,
        rating_avg=float(p.rating_avg or 0),
        rating_count=p.rating_count,
        is_featured=p.is_featured,
        is_active=p.is_active,
        attributes=p.attributes or {},
        images=[ProductImageResponse.model_validate(img) for img in p.images],
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


def build_product_router(
    *,
    get_read_db,
    get_write_db,
    get_cache,
    get_publisher,
    require_admin,
) -> APIRouter:
    router = APIRouter(tags=["Products & Categories"])

    # IMPORTANT: Static routes (/categories, /search, /featured) registered BEFORE /{product_id}
    @router.get("/categories", response_model=list[CategoryResponse])
    async def list_categories(
        session: AsyncSession = Depends(get_read_db),
        cache: ProductCache = Depends(get_cache),
    ) -> list[CategoryResponse]:
        cached = await cache.get_categories()
        if cached is not None:
            return [CategoryResponse.model_validate(c) for c in cached]

        stmt = (
            select(Category, func.count(Product.id).label("product_count"))
            .outerjoin(Product, (Product.category_id == Category.id) & (Product.is_active.is_(True)))
            .where(Category.is_active.is_(True))
            .group_by(Category.id)
            .order_by(Category.name.asc())
        )
        rows = (await session.execute(stmt)).all()
        result = [
            CategoryResponse(
                id=cat.id,
                name=cat.name,
                slug=cat.slug,
                description=cat.description,
                image_url=cat.image_url,
                is_active=cat.is_active,
                product_count=int(count or 0),
            )
            for cat, count in rows
        ]
        await cache.set_categories([r.model_dump(mode="json") for r in result])
        return result

    @router.post("/categories", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
    async def create_category(
        body: CategoryCreateRequest,
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
        cache: ProductCache = Depends(get_cache),
    ) -> CategoryResponse:
        slug = _slugify(body.slug or body.name)
        dup = await session.scalar(
            select(Category).where(or_(Category.slug == slug, func.lower(Category.name) == body.name.lower()))
        )
        if dup is not None:
            raise ConflictError("Category with this name or slug already exists.", code="CATEGORY_EXISTS")

        cat = Category(
            name=body.name.strip(),
            slug=slug,
            description=body.description,
            image_url=body.image_url,
            is_active=True,
        )
        session.add(cat)
        await session.commit()
        await session.refresh(cat)
        await cache.invalidate_product()
        return CategoryResponse(
            id=cat.id,
            name=cat.name,
            slug=cat.slug,
            description=cat.description,
            image_url=cat.image_url,
            is_active=cat.is_active,
            product_count=0,
        )

    @router.get("/featured", response_model=list[ProductResponse])
    async def list_featured_products(
        limit: int = Query(default=8, ge=1, le=24),
        session: AsyncSession = Depends(get_read_db),
        cache: ProductCache = Depends(get_cache),
    ) -> list[ProductResponse]:
        if limit == 8:
            cached = await cache.get_featured()
            if cached is not None:
                return [ProductResponse.model_validate(item) for item in cached]

        stmt = (
            select(Product)
            .where(Product.is_active.is_(True), Product.is_featured.is_(True))
            .order_by(Product.rating_avg.desc(), Product.created_at.desc())
            .limit(limit)
        )
        products = (await session.scalars(stmt)).unique().all()
        result = [_serialize_product(p) for p in products]
        if limit == 8:
            await cache.set_featured([r.model_dump(mode="json") for r in result])
        return result

    @router.get("/search", response_model=ProductListResponse)
    async def search_products(
        q: str = Query(min_length=1, max_length=200),
        category: str | None = Query(default=None),
        min_price_cents: int | None = Query(default=None, ge=0),
        max_price_cents: int | None = Query(default=None, ge=0),
        page: int = Query(default=1, ge=1),
        page_size: int = Query(default=12, ge=1, le=60),
        session: AsyncSession = Depends(get_read_db),
    ) -> ProductListResponse:
        pattern = f"%{q.strip()}%"
        filters = [
            Product.is_active.is_(True),
            or_(
                Product.name.ilike(pattern),
                Product.description.ilike(pattern),
                Product.short_description.ilike(pattern),
                Product.brand.ilike(pattern),
                Product.sku.ilike(pattern),
            ),
        ]
        if category:
            cat = await session.scalar(select(Category).where(Category.slug == category))
            if cat is None:
                return ProductListResponse(items=[], total=0, page=page, page_size=page_size, pages=0)
            filters.append(Product.category_id == cat.id)
        if min_price_cents is not None:
            filters.append(Product.price_cents >= min_price_cents)
        if max_price_cents is not None:
            filters.append(Product.price_cents <= max_price_cents)

        total = int(await session.scalar(select(func.count(Product.id)).where(*filters)) or 0)
        stmt = (
            select(Product)
            .where(*filters)
            .order_by(Product.rating_avg.desc(), Product.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        items = (await session.scalars(stmt)).unique().all()
        return ProductListResponse(
            items=[_serialize_product(p) for p in items],
            total=total,
            page=page,
            page_size=page_size,
            pages=math.ceil(total / page_size) if total else 0,
        )

    @router.get("", response_model=ProductListResponse)
    async def list_products(
        category: str | None = Query(default=None),
        brand: str | None = Query(default=None),
        featured: bool | None = Query(default=None),
        include_inactive: bool = Query(default=False),
        min_price_cents: int | None = Query(default=None, ge=0),
        max_price_cents: int | None = Query(default=None, ge=0),
        sort_by: str = Query(default="newest", pattern="^(newest|price_asc|price_desc|rating)$"),
        page: int = Query(default=1, ge=1),
        page_size: int = Query(default=12, ge=1, le=60),
        session: AsyncSession = Depends(get_read_db),
        cache: ProductCache = Depends(get_cache),
    ) -> ProductListResponse:
        query_key = {
            "category": category,
            "brand": brand,
            "featured": featured,
            "include_inactive": include_inactive,
            "min_price_cents": min_price_cents,
            "max_price_cents": max_price_cents,
            "sort_by": sort_by,
            "page": page,
            "page_size": page_size,
        }
        if not include_inactive:
            cached = await cache.get_product_list(query_key)
            if cached is not None:
                return ProductListResponse.model_validate(cached)

        filters = []
        if not include_inactive:
            filters.append(Product.is_active.is_(True))
        if category:
            cat = await session.scalar(select(Category).where(Category.slug == category))
            if cat is None:
                return ProductListResponse(items=[], total=0, page=page, page_size=page_size, pages=0)
            filters.append(Product.category_id == cat.id)
        if brand:
            filters.append(func.lower(Product.brand) == brand.strip().lower())
        if featured is not None:
            filters.append(Product.is_featured.is_(featured))
        if min_price_cents is not None:
            filters.append(Product.price_cents >= min_price_cents)
        if max_price_cents is not None:
            filters.append(Product.price_cents <= max_price_cents)

        order_clause = {
            "newest": desc(Product.created_at),
            "price_asc": asc(Product.price_cents),
            "price_desc": desc(Product.price_cents),
            "rating": desc(Product.rating_avg),
        }[sort_by]

        total = int(await session.scalar(select(func.count(Product.id)).where(*filters)) or 0)
        stmt = (
            select(Product)
            .where(*filters)
            .order_by(order_clause)
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        items = (await session.scalars(stmt)).unique().all()
        response = ProductListResponse(
            items=[_serialize_product(p) for p in items],
            total=total,
            page=page,
            page_size=page_size,
            pages=math.ceil(total / page_size) if total else 0,
        )
        if not include_inactive:
            await cache.set_product_list(query_key, response.model_dump(mode="json"))
        return response

    @router.get("/{product_id}", response_model=ProductResponse)
    async def get_product(
        product_id: uuid.UUID,
        session: AsyncSession = Depends(get_read_db),
        cache: ProductCache = Depends(get_cache),
    ) -> ProductResponse:
        cached = await cache.get_product(str(product_id))
        if cached is not None:
            return ProductResponse.model_validate(cached)

        product = await session.get(Product, product_id)
        if product is None or not product.is_active:
            raise NotFoundError("Product not found.")
        serialized = _serialize_product(product)
        await cache.set_product(str(product_id), serialized.model_dump(mode="json"))
        return serialized

    @router.post("", response_model=ProductResponse, status_code=status.HTTP_201_CREATED)
    async def create_product(
        body: ProductCreateRequest,
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
        cache: ProductCache = Depends(get_cache),
        publisher: RabbitMQPublisher = Depends(get_publisher),
    ) -> ProductResponse:
        cat = await session.get(Category, body.category_id)
        if cat is None:
            raise NotFoundError("Category not found.")

        slug = _slugify(body.slug or f"{body.name}-{body.sku}")
        dup = await session.scalar(
            select(Product).where(or_(Product.sku == body.sku.strip(), Product.slug == slug))
        )
        if dup is not None:
            raise ConflictError("Product with this SKU or slug already exists.", code="PRODUCT_EXISTS")

        product = Product(
            sku=body.sku.strip(),
            name=body.name.strip(),
            slug=slug,
            short_description=body.short_description,
            description=body.description,
            category_id=body.category_id,
            price_cents=body.price_cents,
            compare_at_price_cents=body.compare_at_price_cents,
            currency=body.currency.upper(),
            brand=body.brand,
            is_featured=body.is_featured,
            is_active=True,
            attributes=body.attributes,
            images=[
                ProductImage(
                    url=img.url,
                    alt_text=img.alt_text,
                    sort_order=img.sort_order,
                    is_primary=img.is_primary or (idx == 0),
                )
                for idx, img in enumerate(body.images)
            ],
        )
        session.add(product)
        await session.commit()
        await session.refresh(product)

        await cache.invalidate_product(str(product.id))
        try:
            await publisher.publish(
                "product.created",
                {"product_id": str(product.id), "sku": product.sku, "name": product.name},
            )
        except Exception as exc:
            logger.warning("Failed to publish product.created: %s", exc)

        return _serialize_product(product)

    @router.put("/{product_id}", response_model=ProductResponse)
    async def update_product(
        product_id: uuid.UUID,
        body: ProductUpdateRequest,
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
        cache: ProductCache = Depends(get_cache),
        publisher: RabbitMQPublisher = Depends(get_publisher),
    ) -> ProductResponse:
        product = await session.get(Product, product_id)
        if product is None:
            raise NotFoundError("Product not found.")

        updates = body.model_dump(exclude_unset=True)
        images_input = updates.pop("images", None)
        if "category_id" in updates and updates["category_id"] is not None:
            cat = await session.get(Category, updates["category_id"])
            if cat is None:
                raise NotFoundError("Target category not found.")

        for field, value in updates.items():
            setattr(product, field, value)

        if images_input is not None:
            product.images.clear()
            for idx, img in enumerate(images_input):
                product.images.append(
                    ProductImage(
                        url=img["url"],
                        alt_text=img.get("alt_text"),
                        sort_order=img.get("sort_order", idx),
                        is_primary=img.get("is_primary", idx == 0),
                    )
                )

        await session.commit()
        await session.refresh(product)
        await cache.invalidate_product(str(product.id))
        try:
            await publisher.publish(
                "product.updated",
                {"product_id": str(product.id), "sku": product.sku, "price_cents": product.price_cents},
            )
        except Exception as exc:
            logger.warning("Failed to publish product.updated: %s", exc)

        return _serialize_product(product)

    @router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_product(
        product_id: uuid.UUID,
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_write_db),
        cache: ProductCache = Depends(get_cache),
        publisher: RabbitMQPublisher = Depends(get_publisher),
    ) -> Response:
        product = await session.get(Product, product_id)
        if product is None:
            raise NotFoundError("Product not found.")
        product.is_active = False
        await session.commit()
        await cache.invalidate_product(str(product.id))
        try:
            await publisher.publish("product.deleted", {"product_id": str(product.id), "sku": product.sku})
        except Exception as exc:
            logger.warning("Failed to publish product.deleted: %s", exc)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router
