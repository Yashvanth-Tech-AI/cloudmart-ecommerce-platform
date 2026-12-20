"""Factory helper for consistent FastAPI service bootstrapping."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from ecommerce_shared.common.config import BaseServiceSettings
from ecommerce_shared.common.errors import register_exception_handlers
from ecommerce_shared.common.middleware import (
    CorrelationIdMiddleware,
    RequestSizeLimitMiddleware,
    SecurityHeadersMiddleware,
)
from ecommerce_shared.logging.logger import configure_logging
from ecommerce_shared.observability.metrics import PrometheusMiddleware, metrics_response


def create_service_app(
    *,
    settings: BaseServiceSettings,
    title: str,
    description: str,
    lifespan: Any = None,
    readiness_check: Callable[[], Awaitable[dict[str, Any]]] | None = None,
) -> FastAPI:
    configure_logging(
        service_name=settings.service_name,
        level=settings.log_level,
        json_format=(settings.log_format.lower() == "json"),
    )

    app = FastAPI(
        title=title,
        description=description,
        version=settings.service_version,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Correlation-ID", "X-Requested-With"],
    )
    app.add_middleware(RequestSizeLimitMiddleware, max_body_bytes=settings.max_request_body_bytes)
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(PrometheusMiddleware, service_name=settings.service_name)
    app.add_middleware(CorrelationIdMiddleware)

    register_exception_handlers(app)

    ops_router = APIRouter(tags=["Operations"])

    @ops_router.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "service": settings.service_name,
            "status": "ok",
            "version": settings.service_version,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    @ops_router.get("/health/live")
    async def liveness() -> dict[str, str]:
        return {"status": "alive", "service": settings.service_name}

    @ops_router.get("/health/ready")
    async def readiness() -> JSONResponse:
        if readiness_check is None:
            return JSONResponse(
                status_code=status.HTTP_200_OK,
                content={"status": "ready", "service": settings.service_name, "checks": {}},
            )
        checks = await readiness_check()
        all_ok = all(bool(v.get("ok", False)) if isinstance(v, dict) else bool(v) for v in checks.values())
        return JSONResponse(
            status_code=status.HTTP_200_OK if all_ok else status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "ready" if all_ok else "not_ready",
                "service": settings.service_name,
                "checks": checks,
            },
        )

    @ops_router.get("/metrics", include_in_schema=False)
    async def prometheus_metrics():
        return metrics_response()

    app.include_router(ops_router)
    return app
