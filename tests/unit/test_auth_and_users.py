"""Unit & integration tests for Auth Service (:8001) and User Service (:8002)."""

from __future__ import annotations

import uuid

import httpx
import pytest

from tests.conftest import init_app_db, load_service_modules


@pytest.mark.asyncio
async def test_auth_lifecycle_refresh_reuse_lockout_and_reset(rsa_keys):
    priv_pem, pub_pem = rsa_keys
    auth_mods = load_service_modules("auth-service")
    settings = auth_mods["config"].AuthSettings(
        app_env="test",
        database_url="sqlite+aiosqlite:///:memory:",
        jwt_private_key_pem=priv_pem,
        jwt_public_key_pem=pub_pem,
        max_failed_login_attempts=3,
        lockout_minutes=15,
        expose_reset_token_in_dev=True,
    )
    app = auth_mods["main"].create_app(settings)
    await init_app_db(app, auth_mods["models"].Base)

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://auth") as client:
        # 1. Health & readiness
        assert (await client.get("/health")).status_code == 200
        assert (await client.get("/health/ready")).status_code == 200

        # 2. Register
        reg = await client.post(
            "/api/auth/register",
            json={
                "email": "Alice@Example.com",
                "password": "StrongPassword123",
                "first_name": "Alice",
                "last_name": "Chen",
            },
        )
        assert reg.status_code == 201, reg.text
        data = reg.json()
        assert data["user"]["email"] == "alice@example.com"
        assert data["user"]["role"] == "customer"
        access_token = data["access_token"]
        refresh_1 = data["refresh_token"]

        # 3. Duplicate registration rejected
        dup = await client.post(
            "/api/auth/register",
            json={"email": "alice@example.com", "password": "StrongPassword123"},
        )
        assert dup.status_code == 409

        # 4. /auth/me with RS256 Bearer token
        me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {access_token}"})
        assert me.status_code == 200
        assert me.json()["email"] == "alice@example.com"

        # 5. Refresh rotation works once
        ref = await client.post("/api/auth/refresh", json={"refresh_token": refresh_1})
        assert ref.status_code == 200
        refresh_2 = ref.json()["refresh_token"]
        assert refresh_2 != refresh_1

        # 6. Replaying rotated refresh_1 triggers reuse detection and revokes the whole family
        replay = await client.post("/api/auth/refresh", json={"refresh_token": refresh_1})
        assert replay.status_code == 401
        assert replay.json()["error"]["code"] == "TOKEN_REUSE_DETECTED"

        # refresh_2 from the same family is now also revoked!
        revoked = await client.post("/api/auth/refresh", json={"refresh_token": refresh_2})
        assert revoked.status_code == 401

        # 7. Brute-force lockout after 3 failed logins
        for _ in range(3):
            bad = await client.post(
                "/api/auth/login",
                json={"email": "alice@example.com", "password": "WrongPassword99"},
            )
            assert bad.status_code == 401

        locked = await client.post(
            "/api/auth/login",
            json={"email": "alice@example.com", "password": "StrongPassword123"},
        )
        assert locked.status_code == 429

        # 8. Forgot & reset password clears lockout and updates hash
        forgot = await client.post("/api/auth/forgot-password", json={"email": "alice@example.com"})
        assert forgot.status_code == 202
        reset_token = forgot.json()["reset_token"]
        assert reset_token

        reset = await client.post(
            "/api/auth/reset-password",
            json={"token": reset_token, "new_password": "BrandNewPassword99"},
        )
        assert reset.status_code == 200

        login_ok = await client.post(
            "/api/auth/login",
            json={"email": "alice@example.com", "password": "BrandNewPassword99"},
        )
        assert login_ok.status_code == 200

    await app.state.db.dispose()


@pytest.mark.asyncio
async def test_user_profile_and_address_isolation(rsa_keys):
    priv_pem, pub_pem = rsa_keys
    auth_mods = load_service_modules("auth-service")
    user_mods = load_service_modules("user-service")

    auth_app = auth_mods["main"].create_app(
        auth_mods["config"].AuthSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_private_key_pem=priv_pem,
            jwt_public_key_pem=pub_pem,
        )
    )
    user_app = user_mods["main"].create_app(
        user_mods["config"].UserSettings(
            app_env="test",
            database_url="sqlite+aiosqlite:///:memory:",
            jwt_public_key_pem=pub_pem,
        )
    )
    await init_app_db(auth_app, auth_mods["models"].Base)
    await init_app_db(user_app, user_mods["models"].Base)

    async with (
        httpx.AsyncClient(transport=httpx.ASGITransport(app=auth_app), base_url="http://auth") as auth_c,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=user_app), base_url="http://user") as user_c,
    ):
        r1 = await auth_c.post("/api/auth/register", json={"email": "u1@test.com", "password": "Password123"})
        r2 = await auth_c.post("/api/auth/register", json={"email": "u2@test.com", "password": "Password123"})
        u1_token, u1_id = r1.json()["access_token"], r1.json()["user"]["id"]
        u2_token = r2.json()["access_token"]

        # Lazy profile creation on /users/me
        me = await user_c.get("/api/users/me", headers={"Authorization": f"Bearer {u1_token}"})
        assert me.status_code == 200
        assert me.json()["user_id"] == u1_id

        # Update own profile
        upd = await user_c.put(
            f"/api/users/{u1_id}",
            headers={"Authorization": f"Bearer {u1_token}"},
            json={"first_name": "Jordan", "last_name": "Lee", "phone": "+1-555-0101"},
        )
        assert upd.status_code == 200
        assert upd.json()["first_name"] == "Jordan"

        # Another customer CANNOT read or modify u1's profile
        forbidden = await user_c.get(f"/api/users/{u1_id}", headers={"Authorization": f"Bearer {u2_token}"})
        assert forbidden.status_code == 403

        # Address CRUD + single-default enforcement
        a1 = await user_c.post(
            "/api/users/addresses",
            headers={"Authorization": f"Bearer {u1_token}"},
            json={
                "label": "Home",
                "full_name": "Jordan Lee",
                "line1": "100 Main St",
                "city": "Seattle",
                "state": "WA",
                "postal_code": "98101",
                "country": "US",
            },
        )
        assert a1.status_code == 201
        assert a1.json()["is_default"] is True

        a2 = await user_c.post(
            "/api/users/addresses",
            headers={"Authorization": f"Bearer {u1_token}"},
            json={
                "label": "Work",
                "full_name": "Jordan Lee",
                "line1": "200 Cloud Ave",
                "city": "Bellevue",
                "state": "WA",
                "postal_code": "98004",
                "country": "US",
                "is_default": True,
            },
        )
        assert a2.status_code == 201
        listed = (await user_c.get("/api/users/addresses", headers={"Authorization": f"Bearer {u1_token}"})).json()
        defaults = [a for a in listed if a["is_default"]]
        assert len(defaults) == 1
        assert defaults[0]["label"] == "Work"

        # Idempotent event handling
        ev_id = str(uuid.uuid4())
        payload = {"event_id": ev_id, "event_type": "auth.user.registered", "data": {"user_id": str(uuid.uuid4()), "email": "ev@test.com", "first_name": "Ev"}}
        await user_app.state.handle_registration_event(payload)
        await user_app.state.handle_registration_event(payload)  # duplicate safely ignored

    await auth_app.state.db.dispose()
    await user_app.state.db.dispose()
