"""Unit tests for Inventory Service (:8006) & Payment Service (:8007)."""

from __future__ import annotations

import datetime
import uuid

import httpx
import jwt
import pytest

from tests.conftest import init_app_db, load_service_modules


def _admin_headers(priv_pem: str) -> dict[str, str]:
    now = datetime.datetime.now(datetime.timezone.utc)
    token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "email": "admin@test.com",
            "role": "admin",
            "type": "access",
            "jti": str(uuid.uuid4()),
            "iss": "ecommerce-auth-service",
            "aud": "ecommerce-platform",
            "iat": int(now.timestamp()),
            "exp": int((now + datetime.timedelta(minutes=15)).timestamp()),
        },
        priv_pem,
        algorithm="RS256",
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_inventory_oversell_prevention_idempotency_and_release(rsa_keys):
    priv_pem, pub_pem = rsa_keys
    inv_mods = load_service_modules("inventory-service")
    internal_tok = "internal-secret-token"
    app = inv_mods["main"].create_app(
        inv_mods["config"].InventorySettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
        )
    )
    await init_app_db(app, inv_mods["models"].Base)

    pid = str(uuid.uuid4())
    order1 = str(uuid.uuid4())
    order2 = str(uuid.uuid4())

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://inv") as client:
        # Admin seeds 5 units
        put = await client.put(
            f"/api/inventory/{pid}",
            headers=_admin_headers(priv_pem),
            json={"sku": "SKU-LIM-1", "quantity_on_hand": 5, "reorder_threshold": 3},
        )
        assert put.status_code == 200
        assert put.json()["quantity_available"] == 5

        # Order 1 reserves 4 units
        res1 = await client.post(
            "/api/inventory/reserve",
            headers={"X-Internal-Service-Token": internal_tok},
            json={"order_id": order1, "items": [{"product_id": pid, "quantity": 4}]},
        )
        assert res1.status_code == 200

        # Idempotent retry for order1 returns same reservation without double-reserving
        res1_dup = await client.post(
            "/api/inventory/reserve",
            headers={"X-Internal-Service-Token": internal_tok},
            json={"order_id": order1, "items": [{"product_id": pid, "quantity": 4}]},
        )
        assert res1_dup.status_code == 200
        assert res1_dup.json()["reservation_id"] == res1.json()["reservation_id"]

        # Available is 1 -> appears in low-stock endpoint
        stock = (await client.get(f"/api/inventory/{pid}")).json()
        assert stock["quantity_available"] == 1
        assert stock["is_low_stock"] is True
        low = (await client.get("/api/inventory/low-stock", headers=_admin_headers(priv_pem))).json()
        assert len(low) == 1

        # Order 2 trying to reserve 2 units is BLOCKED (prevents overselling)
        oversell = await client.post(
            "/api/inventory/reserve",
            headers={"X-Internal-Service-Token": internal_tok},
            json={"order_id": order2, "items": [{"product_id": pid, "quantity": 2}]},
        )
        assert oversell.status_code == 409
        assert oversell.json()["error"]["code"] == "INSUFFICIENT_STOCK"

        # Release Order 1 -> available returns to 5
        rel = await client.post(
            "/api/inventory/release",
            headers={"X-Internal-Service-Token": internal_tok},
            json={"order_id": order1, "reason": "payment_failed"},
        )
        assert rel.status_code == 200
        assert (await client.get(f"/api/inventory/{pid}")).json()["quantity_available"] == 5

    await app.state.db.dispose()


@pytest.mark.asyncio
async def test_payment_state_machine_idempotency_and_pci_rejection(rsa_keys):
    priv_pem, pub_pem = rsa_keys
    pay_mods = load_service_modules("payment-service")
    internal_tok = "internal-secret-token"
    app = pay_mods["main"].create_app(
        pay_mods["config"].PaymentSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
            internal_service_token=internal_tok,
        )
    )
    await init_app_db(app, pay_mods["models"].Base)

    headers = {"X-Internal-Service-Token": internal_tok, "Idempotency-Key": "pay-idem-1"}
    order_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://pay") as client:
        # PCI safety: raw card_number / cvv fields are strictly forbidden (422)
        bad_pci = await client.post(
            "/api/payments/initiate",
            headers=headers,
            json={
                "order_id": order_id,
                "user_id": user_id,
                "amount_cents": 5000,
                "card_number": "4111111111111111",
                "cvv": "123",
            },
        )
        assert bad_pci.status_code == 422

        # Initiate payment + idempotent replay
        p1 = await client.post(
            "/api/payments/initiate",
            headers=headers,
            json={"order_id": order_id, "user_id": user_id, "amount_cents": 5000},
        )
        assert p1.status_code == 201
        p2 = await client.post(
            "/api/payments/initiate",
            headers=headers,
            json={"order_id": order_id, "user_id": user_id, "amount_cents": 5000},
        )
        assert p2.json()["id"] == p1.json()["id"]
        pid = p1.json()["id"]

        # Confirm -> CONFIRMED
        conf = await client.post(
            f"/api/payments/{pid}/confirm",
            headers={"X-Internal-Service-Token": internal_tok},
            json={"mock_outcome": "succeed"},
        )
        assert conf.status_code == 200
        assert conf.json()["status"] == "CONFIRMED"

        # Refund -> REFUNDED
        ref = await client.post(
            f"/api/payments/{pid}/refund",
            headers={"X-Internal-Service-Token": internal_tok},
            json={"reason": "order_cancelled"},
        )
        assert ref.status_code == 200
        assert ref.json()["status"] == "REFUNDED"
        assert ref.json()["refunded_amount_cents"] == 5000

    await app.state.db.dispose()
