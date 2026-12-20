"""Unit & integration tests for Product Service (:8003) including RBAC & Redis cache fallback."""

from __future__ import annotations

import datetime
import uuid

import httpx
import jwt
import pytest

from tests.conftest import init_app_db, load_service_modules


class FakeRedis:
    """In-memory async Redis stand-in that can also simulate Redis outages."""

    def __init__(self, fail_mode: bool = False) -> None:
        self.store: dict[str, str] = {}
        self.fail_mode = fail_mode

    async def ping(self) -> bool:
        if self.fail_mode:
            raise ConnectionError("Redis unavailable")
        return True

    async def get(self, key: str):
        if self.fail_mode:
            raise ConnectionError("Redis unavailable")
        return self.store.get(key)

    async def setex(self, key: str, _ttl: int, value: str):
        if self.fail_mode:
            raise ConnectionError("Redis unavailable")
        self.store[key] = value

    async def delete(self, *keys: str):
        if self.fail_mode:
            raise ConnectionError("Redis unavailable")
        for k in keys:
            self.store.pop(k, None)

    async def incr(self, key: str):
        if self.fail_mode:
            raise ConnectionError("Redis unavailable")
        val = int(self.store.get(key, "1")) + 1
        self.store[key] = str(val)
        return val

    async def aclose(self):
        pass


def _make_jwt(priv_pem: str, role: str) -> str:
    now = datetime.datetime.now(datetime.timezone.utc)
    return jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "email": f"{role}@test.com",
            "role": role,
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


@pytest.mark.asyncio
async def test_product_rbac_cache_invalidation_and_redis_outage_fallback(rsa_keys):
    priv_pem, pub_pem = rsa_keys
    prod_mods = load_service_modules("product-service")
    fake_redis = FakeRedis()
    cache = prod_mods["cache"].ProductCache(None, client_override=fake_redis)

    app = prod_mods["main"].create_app(
        prod_mods["config"].ProductSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
        ),
        cache_override=cache,
    )
    await init_app_db(app, prod_mods["models"].Base)

    admin_hdr = {"Authorization": f"Bearer {_make_jwt(priv_pem, 'admin')}"}
    cust_hdr = {"Authorization": f"Bearer {_make_jwt(priv_pem, 'customer')}"}

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://product") as client:
        # Customer CANNOT create categories or products
        forb = await client.post("/api/products/categories", headers=cust_hdr, json={"name": "Gadgets"})
        assert forb.status_code == 403

        # Admin creates category & product
        cat = await client.post("/api/products/categories", headers=admin_hdr, json={"name": "Laptops"})
        assert cat.status_code == 201
        cat_id = cat.json()["id"]

        prod = await client.post(
            "/api/products",
            headers=admin_hdr,
            json={
                "sku": "SKU-LAP-1",
                "name": "DevBook Pro",
                "category_id": cat_id,
                "price_cents": 159900,
                "brand": "CloudTech",
                "is_featured": True,
                "images": [{"url": "https://example.com/laptop.jpg", "is_primary": True}],
            },
        )
        assert prod.status_code == 201
        pid = prod.json()["id"]

        # GET populates Redis cache
        g1 = await client.get(f"/api/products/{pid}")
        assert g1.status_code == 200
        assert g1.json()["price_cents"] == 159900
        assert f"ecom:v1:product:{pid}" in fake_redis.store

        # Admin PUT invalidates cache and serves updated price
        u1 = await client.put(f"/api/products/{pid}", headers=admin_hdr, json={"price_cents": 149900})
        assert u1.status_code == 200
        assert f"ecom:v1:product:{pid}" not in fake_redis.store

        g2 = await client.get(f"/api/products/{pid}")
        assert g2.json()["price_cents"] == 149900

        # Static routes (/featured, /search, /categories) work and never collide with /{product_id}
        assert len((await client.get("/api/products/featured")).json()) == 1
        assert (await client.get("/api/products/search", params={"q": "DevBook"})).json()["total"] == 1
        assert len((await client.get("/api/products/categories")).json()) == 1

        # Graceful Redis failure: product catalog continues serving cleanly from DB!
        fake_redis.fail_mode = True
        g3 = await client.get(f"/api/products/{pid}")
        assert g3.status_code == 200
        assert g3.json()["name"] == "DevBook Pro"

    await app.state.db.dispose()
