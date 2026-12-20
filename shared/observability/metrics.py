"""Prometheus HTTP & domain metrics helpers for all microservices."""

from __future__ import annotations

import time

from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

HTTP_REQUESTS_TOTAL = Counter(
    "ecommerce_http_requests_total",
    "Total HTTP requests handled by the microservice",
    ["service", "method", "path_template", "status_code"],
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "ecommerce_http_request_duration_seconds",
    "HTTP request latency in seconds",
    ["service", "method", "path_template"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)

HTTP_ERRORS_TOTAL = Counter(
    "ecommerce_http_errors_total",
    "Total HTTP 4xx and 5xx responses",
    ["service", "method", "path_template", "status_class"],
)


class PrometheusMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, service_name: str) -> None:
        super().__init__(app)
        self.service_name = service_name

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if request.url.path == "/metrics":
            return await call_next(request)

        start = time.perf_counter()
        response = await call_next(request)
        duration = time.perf_counter() - start

        route = request.scope.get("route")
        path_template = getattr(route, "path", request.url.path)
        status_code = str(response.status_code)

        HTTP_REQUESTS_TOTAL.labels(
            service=self.service_name,
            method=request.method,
            path_template=path_template,
            status_code=status_code,
        ).inc()
        HTTP_REQUEST_DURATION_SECONDS.labels(
            service=self.service_name,
            method=request.method,
            path_template=path_template,
        ).observe(duration)

        if response.status_code >= 400:
            status_class = f"{response.status_code // 100}xx"
            HTTP_ERRORS_TOTAL.labels(
                service=self.service_name,
                method=request.method,
                path_template=path_template,
                status_class=status_class,
            ).inc()

        return response


def metrics_response() -> Response:
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)
