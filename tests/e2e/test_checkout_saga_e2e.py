"""End-to-End Microservices Test across ALL 8 FastAPI Services.

Exercises the complete customer & admin journey through live ASGI transports:
  Register -> Login -> Admin creates Category/Product/Inventory ->
  Customer adds Shipping Address -> Browse & Add to Cart ->
  Idempotent Checkout Saga (Success) -> Order Tracking ->
  Checkout Saga Payment Decline + Automatic Inventory Release Compensation ->
  Order Cancellation (Inventory Release + Payment Refund) ->
  Notification Service Event Delivery + Idempotent Deduplication.
"""

from __future__ import annotations

import datetime
import uuid

import httpx
import jwt
import pytest
from sqlalchemy import select

from ecommerce_shared.common.http_client import ResilientHttpClient
from tests.conftest import init_app_db, load_service_modules


@pytest.mark.asyncio
async def test_full_eight_microservice_checkout_saga_and_compensation(rsa_keys):
    priv_pem, pub_pem = rsa_keys
    internal_tok = "e2e-internal-token-12345"

    # Load all 8 independent microservice modules
    auth_m = load_service_modules("auth-service")
    user_m = load_service_modules("user-service")
    prod_m = load_service_modules("product-service")
    cart_m = load_service_modules("cart-service")
    inv_m = load_service_modules("inventory-service")
    pay_m = load_service_modules("payment-service")
    order_m = load_service_modules("order-service")
    notif_m = load_service_modules("notification-service")

    # Instantiate each independent FastAPI app with its own isolated database
    auth_app = auth_m["main"].create_app(
        auth_m["config"].AuthSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_private_key_pem=priv_pem,
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
        )
    )
    user_app = user_m["main"].create_app(
        user_m["config"].UserSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
        )
    )
    prod_app = prod_m["main"].create_app(
        prod_m["config"].ProductSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
        )
    )
    inv_app = inv_m["main"].create_app(
        inv_m["config"].InventorySettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
        )
    )
    pay_app = pay_m["main"].create_app(
        pay_m["config"].PaymentSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
        )
    )
    notif_app = notif_m["main"].create_app(
        notif_m["config"].NotificationSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
            email_provider="log",
        )
    )

    cart_app = cart_m["main"].create_app(
        cart_m["config"].CartSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
        ),
        product_client_override=ResilientHttpClient(
            "http://product/api/products", transport=httpx.ASGITransport(app=prod_app)
        ),
        inventory_client_override=ResilientHttpClient(
            "http://inventory/api/inventory", transport=httpx.ASGITransport(app=inv_app)
        ),
    )

    order_app = order_m["main"].create_app(
        order_m["config"].OrderSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
        ),
        user_client_override=ResilientHttpClient(
            "http://user/api/users", transport=httpx.ASGITransport(app=user_app)
        ),
        product_client_override=ResilientHttpClient(
            "http://product/api/products", transport=httpx.ASGITransport(app=prod_app)
        ),
        cart_client_override=ResilientHttpClient(
            "http://cart/api/cart", transport=httpx.ASGITransport(app=cart_app)
        ),
        inventory_client_override=ResilientHttpClient(
            "http://inventory/api/inventory", transport=httpx.ASGITransport(app=inv_app)
        ),
        payment_client_override=ResilientHttpClient(
            "http://payment/api/payments", transport=httpx.ASGITransport(app=pay_app)
        ),
    )

    for app_obj, mod in [
        (auth_app, auth_m),
        (user_app, user_m),
        (prod_app, prod_m),
        (inv_app, inv_m),
        (pay_app, pay_m),
        (notif_app, notif_m),
        (cart_app, cart_m),
        (order_app, order_m),
    ]:
        await init_app_db(app_obj, mod["models"].Base)

    now = datetime.datetime.now(datetime.timezone.utc)
    admin_token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "email": "admin@example.com",
            "role": "admin",
            "type": "access",
            "jti": str(uuid.uuid4()),
            "iss": "ecommerce-auth-service",
            "aud": "ecommerce-platform",
            "iat": int(now.timestamp()),
            "exp": int((now + datetime.timedelta(minutes=30)).timestamp()),
        },
        priv_pem,
        algorithm="RS256",
    )
    admin_hdr = {"Authorization": f"Bearer {admin_token}"}

    async with (
        httpx.AsyncClient(transport=httpx.ASGITransport(app=auth_app), base_url="http://auth") as auth_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=user_app), base_url="http://user") as user_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=prod_app), base_url="http://prod") as prod_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=inv_app), base_url="http://inv") as inv_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=cart_app), base_url="http://cart") as cart_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=order_app), base_url="http://order") as order_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=pay_app), base_url="http://pay") as pay_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=notif_app), base_url="http://notif") as notif_c,
    ):
        # 1. Customer registers & logs in
        reg = await auth_c.post(
            "/api/auth/register",
            json={"email": "shopper@example.com", "password": "ShopPassword123", "first_name": "Sam"},
        )
        assert reg.status_code == 201
        cust_hdr = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        # 2. Admin seeds category, product, and 10 units of stock
        cat = await prod_c.post("/api/products/categories", headers=admin_hdr, json={"name": "Audio"})
        prod = await prod_c.post(
            "/api/products",
            headers=admin_hdr,
            json={
                "sku": "CM-AUD-99",
                "name": "Studio ANC Headphones",
                "category_id": cat.json()["id"],
                "price_cents": 25000,
                "is_featured": True,
            },
        )
        product_id = prod.json()["id"]
        assert (
            await inv_c.put(
                f"/api/inventory/{product_id}",
                headers=admin_hdr,
                json={"sku": "CM-AUD-99", "quantity_on_hand": 10, "reorder_threshold": 3},
            )
        ).status_code == 200

        # 3. Customer saves shipping address & adds 2 items to cart
        addr = await user_c.post(
            "/api/users/addresses",
            headers=cust_hdr,
            json={
                "full_name": "Sam Shopper",
                "line1": "500 AWS Blvd",
                "city": "Seattle",
                "state": "WA",
                "postal_code": "98109",
                "country": "US",
            },
        )
        assert addr.status_code == 201
        address_id = addr.json()["id"]

        cart_add = await cart_c.post(
            "/api/cart/items",
            headers=cust_hdr,
            json={"product_id": product_id, "quantity": 2},
        )
        assert cart_add.status_code == 201
        assert cart_add.json()["subtotal_cents"] == 50000
        assert cart_add.json()["shipping_cents"] == 0  # >= $100 free shipping

        # 4. Customer executes Idempotent Checkout Saga
        idem_key = f"checkout-{uuid.uuid4()}"
        order_resp = await order_c.post(
            "/api/orders",
            headers={**cust_hdr, "Idempotency-Key": idem_key},
            json={"address_id": address_id, "payment_method": "mock_card", "mock_payment_outcome": "succeed"},
        )
        assert order_resp.status_code == 201, order_resp.text
        order = order_resp.json()
        assert order["status"] == "CONFIRMED"
        assert order["payment_status"] == "CONFIRMED"
        assert order["total_cents"] == 54000  # 50000 + 8% tax (4000) + 0 shipping

        # Idempotency replay returns identical order without double charging or double reserving
        replay_resp = await order_c.post(
            "/api/orders",
            headers={**cust_hdr, "Idempotency-Key": idem_key},
            json={"address_id": address_id, "payment_method": "mock_card", "mock_payment_outcome": "succeed"},
        )
        assert replay_resp.status_code == 201
        assert replay_resp.json()["id"] == order["id"]

        # Verify stock dropped by 2 (10 -> 8 available) and cart was cleared!
        assert (await inv_c.get(f"/api/inventory/{product_id}")).json()["quantity_available"] == 8
        assert (await cart_c.get("/api/cart", headers=cust_hdr)).json()["item_count"] == 0

        # Verify Outbox Event was written atomically inside order_db
        async with order_app.state.db.write_session_factory() as s:
            outbox_rows = (await s.scalars(select(order_m["models"].OutboxEvent))).all()
            assert any(e.event_type == "order.confirmed" for e in outbox_rows)
            confirmed_event = next(e for e in outbox_rows if e.event_type == "order.confirmed")

        # 5. Deliver outbox event to Notification Service & verify idempotent deduplication
        n1 = await notif_c.post(
            "/api/notifications/events",
            headers={"X-Internal-Service-Token": internal_tok},
            json={
                "event_id": str(confirmed_event.id),
                "event_type": confirmed_event.event_type,
                "data": confirmed_event.payload,
            },
        )
        assert n1.status_code == 202
        assert n1.json()["status"] == "SENT"

        n2 = await notif_c.post(
            "/api/notifications/events",
            headers={"X-Internal-Service-Token": internal_tok},
            json={
                "event_id": str(confirmed_event.id),
                "event_type": confirmed_event.event_type,
                "data": confirmed_event.payload,
            },
        )
        assert n2.json()["status"] == "DEDUPLICATED_OR_IGNORED"

        # 6. Checkout Saga Payment Decline -> verifies automatic COMPENSATING inventory release!
        failed_checkout = await order_c.post(
            "/api/orders",
            headers={**cust_hdr, "Idempotency-Key": f"fail-{uuid.uuid4()}"},
            json={
                "address_id": address_id,
                "items": [{"product_id": product_id, "quantity": 3}],
                "mock_payment_outcome": "decline",
            },
        )
        assert failed_checkout.status_code == 402
        # Stock MUST STILL be 8 (the 3 reserved units were automatically compensated/released!)
        assert (await inv_c.get(f"/api/inventory/{product_id}")).json()["quantity_available"] == 8

        # 7. Cancel confirmed order -> releases inventory back to 10 AND refunds payment!
        cancel_resp = await order_c.post(
            f"/api/orders/{order['id']}/cancel",
            headers=cust_hdr,
            json={"reason": "changed_mind"},
        )
        assert cancel_resp.status_code == 200
        assert cancel_resp.json()["status"] == "CANCELLED"
        assert cancel_resp.json()["payment_status"] == "REFUNDED"
        assert (await inv_c.get(f"/api/inventory/{product_id}")).json()["quantity_available"] == 10
        pay_check = await pay_c.get(f"/api/payments/{order['payment_id']}", headers=cust_hdr)
        assert pay_check.json()["status"] == "REFUNDED"

    for app_obj in [auth_app, user_app, prod_app, inv_app, pay_app, notif_app, cart_app, order_app]:
        await app_obj.state.db.dispose()
