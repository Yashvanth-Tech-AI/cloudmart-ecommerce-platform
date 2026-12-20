"""Phase 7 validation tests: Circuit Breaker, Secret Redaction, Security Headers & OpenAPI Contracts."""

from __future__ import annotations

import httpx
import pytest

from ecommerce_shared.common.errors import ServiceUnavailableError
from ecommerce_shared.common.http_client import ResilientHttpClient
from ecommerce_shared.logging.logger import redact_secrets
from tests.conftest import init_app_db, load_service_modules


def test_secret_log_redaction():
    sample = "Failed connect password=SuperSecret123 token=eyJabc123 cvv=999 safe=ok"
    redacted = redact_secrets(sample)
    assert "SuperSecret123" not in redacted
    assert "eyJabc123" not in redacted
    assert "999" not in redacted
    assert "safe=ok" in redacted


@pytest.mark.asyncio
async def test_circuit_breaker_opens_after_repeated_failures():
    def failing_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": "down"})

    client = ResilientHttpClient(
        "http://downstream",
        max_retries=0,
        failure_threshold=2,
        recovery_timeout=60.0,
        transport=httpx.MockTransport(failing_handler),
    )

    r1 = await client.request("GET", "/test")
    assert r1.status_code == 503
    r2 = await client.request("GET", "/test")
    assert r2.status_code == 503
    assert client.breaker.state == "OPEN"

    with pytest.raises(ServiceUnavailableError) as exc_info:
        await client.request("GET", "/test")
    assert exc_info.value.code == "CIRCUIT_BREAKER_OPEN"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "svc_dir,settings_cls",
    [
        ("auth-service", "AuthSettings"),
        ("user-service", "UserSettings"),
        ("product-service", "ProductSettings"),
        ("cart-service", "CartSettings"),
        ("order-service", "OrderSettings"),
        ("inventory-service", "InventorySettings"),
        ("payment-service", "PaymentSettings"),
        ("notification-service", "NotificationSettings"),
    ],
)
async def test_all_eight_microservices_expose_openapi_health_metrics_and_security_headers(
    rsa_keys, svc_dir: str, settings_cls: str
):
    priv_pem, pub_pem = rsa_keys
    mods = load_service_modules(svc_dir)
    kwargs = {
        "app_env": "test",
        "database_url": "sqlite+aiosqlite:///:memory:",
        "jwt_public_key_pem": pub_pem,
    }
    if svc_dir == "auth-service":
        kwargs["jwt_private_key_pem"] = priv_pem

    app = mods["main"].create_app(getattr(mods["config"], settings_cls)(**kwargs))
    await init_app_db(app, mods["models"].Base)

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://svc") as client:
        health = await client.get("/health")
        assert health.status_code == 200
        assert health.headers.get("x-content-type-options") == "nosniff"
        assert health.headers.get("x-frame-options") == "DENY"
        assert health.headers.get("x-correlation-id")

        live = await client.get("/health/live")
        assert live.status_code == 200

        ready = await client.get("/health/ready")
        assert ready.status_code == 200

        metrics = await client.get("/metrics")
        assert metrics.status_code == 200
        assert "ecommerce_http_requests_total" in metrics.text

        openapi = await client.get("/openapi.json")
        assert openapi.status_code == 200
        assert openapi.json()["paths"]

    await app.state.db.dispose()
