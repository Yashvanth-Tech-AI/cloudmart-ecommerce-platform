"""HTTP API routes for Cart Service."""

from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import ConflictError, NotFoundError, ServiceUnavailableError
from ecommerce_shared.common.http_client import ResilientHttpClient
from ecommerce_shared.security.jwt import TokenClaims

from .config import CartSettings
from .models import Cart, CartItem
from .schemas import AddCartItemRequest, CartItemResponse, CartResponse, UpdateCartItemRequest

logger = logging.getLogger("cart-service.routes")


def _compute_cart_response(cart: Cart, settings: CartSettings) -> CartResponse:
    items_resp: list[CartItemResponse] = []
    subtotal_cents = 0
    item_count = 0

    for item in cart.items:
        line_total = item.unit_price_cents * item.quantity
        subtotal_cents += line_total
        item_count += item.quantity
        items_resp.append(
            CartItemResponse(
                id=item.id,
                product_id=item.product_id,
                product_name=item.product_name,
                product_sku=item.product_sku,
                image_url=item.image_url,
                unit_price_cents=item.unit_price_cents,
                quantity=item.quantity,
                line_total_cents=line_total,
            )
        )

    tax_cents = round(subtotal_cents * settings.tax_rate) if subtotal_cents > 0 else 0
    if subtotal_cents == 0 or subtotal_cents >= settings.free_shipping_threshold_cents:
        shipping_cents = 0
    else:
        shipping_cents = settings.flat_shipping_cents

    total_cents = subtotal_cents + tax_cents + shipping_cents
    return CartResponse(
        id=cart.id,
        user_id=cart.user_id,
        currency=cart.currency,
        items=items_resp,
        item_count=item_count,
        subtotal_cents=subtotal_cents,
        tax_cents=tax_cents,
        shipping_cents=shipping_cents,
        total_cents=total_cents,
        updated_at=cart.updated_at,
    )


async def _get_or_create_cart(session: AsyncSession, user_id: uuid.UUID) -> Cart:
    cart = await session.scalar(select(Cart).where(Cart.user_id == user_id))
    if cart is None:
        cart = Cart(user_id=user_id, currency="USD")
        session.add(cart)
        await session.flush()
        await session.refresh(cart)
    return cart


async def _fetch_product(product_client: ResilientHttpClient, product_id: uuid.UUID) -> dict:
    resp = await product_client.request("GET", f"/{product_id}")
    if resp.status_code == 404:
        raise NotFoundError("Product does not exist or is no longer available.")
    if resp.status_code >= 500:
        raise ServiceUnavailableError("Product Service is temporarily unavailable.")
    resp.raise_for_status()
    return resp.json()


async def _verify_stock(
    inventory_client: ResilientHttpClient, product_id: uuid.UUID, desired_qty: int
) -> None:
    try:
        resp = await inventory_client.request("GET", f"/{product_id}")
        if resp.status_code == 404:
            raise ConflictError("Product is currently out of stock.", code="OUT_OF_STOCK")
        if resp.status_code == 200:
            data = resp.json()
            available = int(data.get("quantity_available", 0))
            if desired_qty > available:
                raise ConflictError(
                    f"Only {available} unit(s) currently available in stock.",
                    code="INSUFFICIENT_STOCK",
                    details={"available": available, "requested": desired_qty},
                )
    except (ConflictError, NotFoundError):
        raise
    except Exception as exc:
        logger.warning("Inventory check skipped due to downstream error: %s", exc)


def build_cart_router(
    *,
    get_write_db,
    get_current_user,
    get_settings,
    get_product_client,
    get_inventory_client,
) -> APIRouter:
    router = APIRouter(tags=["Shopping Cart"])

    @router.get("", response_model=CartResponse)
    async def get_cart(
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
        settings: CartSettings = Depends(get_settings),
    ) -> CartResponse:
        cart = await _get_or_create_cart(session, uuid.UUID(current_user.user_id))
        await session.commit()
        await session.refresh(cart)
        return _compute_cart_response(cart, settings)

    @router.post("/items", response_model=CartResponse, status_code=status.HTTP_201_CREATED)
    async def add_cart_item(
        body: AddCartItemRequest,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
        settings: CartSettings = Depends(get_settings),
        product_client: ResilientHttpClient = Depends(get_product_client),
        inventory_client: ResilientHttpClient = Depends(get_inventory_client),
    ) -> CartResponse:
        product = await _fetch_product(product_client, body.product_id)
        cart = await _get_or_create_cart(session, uuid.UUID(current_user.user_id))

        existing = next((i for i in cart.items if i.product_id == body.product_id), None)
        desired_qty = (existing.quantity + body.quantity) if existing else body.quantity
        if desired_qty > 100:
            raise ConflictError("Maximum quantity per product is 100.", code="MAX_QUANTITY_EXCEEDED")

        await _verify_stock(inventory_client, body.product_id, desired_qty)

        images = product.get("images") or []
        primary_img = next((img["url"] for img in images if img.get("is_primary")), None)
        if not primary_img and images:
            primary_img = images[0].get("url")

        if existing:
            existing.quantity = desired_qty
            existing.unit_price_cents = int(product["price_cents"])
            existing.product_name = str(product["name"])
            existing.product_sku = str(product["sku"])
            existing.image_url = primary_img
        else:
            cart.items.append(
                CartItem(
                    cart_id=cart.id,
                    product_id=body.product_id,
                    product_name=str(product["name"]),
                    product_sku=str(product["sku"]),
                    image_url=primary_img,
                    unit_price_cents=int(product["price_cents"]),
                    quantity=desired_qty,
                )
            )

        await session.commit()
        await session.refresh(cart)
        return _compute_cart_response(cart, settings)

    @router.put("/items/{item_id}", response_model=CartResponse)
    async def update_cart_item(
        item_id: uuid.UUID,
        body: UpdateCartItemRequest,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
        settings: CartSettings = Depends(get_settings),
        inventory_client: ResilientHttpClient = Depends(get_inventory_client),
    ) -> CartResponse:
        cart = await _get_or_create_cart(session, uuid.UUID(current_user.user_id))
        item = next((i for i in cart.items if i.id == item_id), None)
        if item is None:
            raise NotFoundError("Cart item not found.")

        if body.quantity == 0:
            await session.delete(item)
        else:
            await _verify_stock(inventory_client, item.product_id, body.quantity)
            item.quantity = body.quantity

        await session.commit()
        await session.refresh(cart)
        return _compute_cart_response(cart, settings)

    @router.delete("/items/{item_id}", response_model=CartResponse)
    async def remove_cart_item(
        item_id: uuid.UUID,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
        settings: CartSettings = Depends(get_settings),
    ) -> CartResponse:
        cart = await _get_or_create_cart(session, uuid.UUID(current_user.user_id))
        item = next((i for i in cart.items if i.id == item_id), None)
        if item is None:
            raise NotFoundError("Cart item not found.")
        await session.delete(item)
        await session.commit()
        await session.refresh(cart)
        return _compute_cart_response(cart, settings)

    @router.delete("", status_code=status.HTTP_204_NO_CONTENT)
    async def clear_cart(
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> Response:
        cart = await session.scalar(select(Cart).where(Cart.user_id == uuid.UUID(current_user.user_id)))
        if cart is not None:
            cart.items.clear()
            await session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router
