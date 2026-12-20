"""Resilient async HTTP client with timeouts, bounded retries, and per-host circuit breaker."""

from __future__ import annotations

import asyncio
import logging
import random
import time
from typing import Any

import httpx

from ecommerce_shared.common.errors import ServiceUnavailableError
from ecommerce_shared.logging.logger import get_correlation_id

logger = logging.getLogger("ecommerce.http_client")

RETRYABLE_STATUS_CODES = {502, 503, 504}


class CircuitBreaker:
    """Lightweight state-machine circuit breaker (CLOSED -> OPEN -> HALF_OPEN)."""

    def __init__(self, failure_threshold: int = 5, recovery_timeout: float = 20.0) -> None:
        self.failure_threshold = failure_threshold
        self.recovery_timeout = recovery_timeout
        self.failure_count = 0
        self.opened_at: float | None = None
        self.state = "CLOSED"

    def allow_request(self) -> bool:
        if self.state == "CLOSED":
            return True
        if self.state == "OPEN":
            if self.opened_at is not None and (time.monotonic() - self.opened_at) >= self.recovery_timeout:
                self.state = "HALF_OPEN"
                return True
            return False
        return True

    def record_success(self) -> None:
        self.failure_count = 0
        self.opened_at = None
        self.state = "CLOSED"

    def record_failure(self) -> None:
        self.failure_count += 1
        if self.failure_count >= self.failure_threshold:
            self.state = "OPEN"
            self.opened_at = time.monotonic()


class ResilientHttpClient:
    """Async HTTP client for synchronous microservice-to-microservice communication."""

    def __init__(
        self,
        base_url: str,
        *,
        connect_timeout: float = 2.0,
        read_timeout: float = 5.0,
        max_retries: int = 2,
        failure_threshold: int = 5,
        recovery_timeout: float = 20.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.max_retries = max_retries
        self.breaker = CircuitBreaker(failure_threshold=failure_threshold, recovery_timeout=recovery_timeout)
        self._timeout = httpx.Timeout(read_timeout, connect=connect_timeout, pool=2.0)
        self._transport = transport

    async def request(
        self,
        method: str,
        path: str,
        *,
        headers: dict[str, str] | None = None,
        json: Any | None = None,
        params: dict[str, Any] | None = None,
        idempotent: bool | None = None,
    ) -> httpx.Response:
        if not self.breaker.allow_request():
            raise ServiceUnavailableError(
                f"Circuit breaker open for upstream {self.base_url}.",
                code="CIRCUIT_BREAKER_OPEN",
            )

        req_headers = dict(headers or {})
        cid = get_correlation_id()
        if cid and "X-Correlation-ID" not in req_headers:
            req_headers["X-Correlation-ID"] = cid

        can_retry = (
            idempotent
            if idempotent is not None
            else (method.upper() in {"GET", "HEAD", "OPTIONS", "PUT", "DELETE"} or "Idempotency-Key" in req_headers)
        )
        attempts = (self.max_retries + 1) if can_retry else 1
        last_exc: Exception | None = None

        target_url = f"{self.base_url}{path}" if path else self.base_url
        async with httpx.AsyncClient(
            timeout=self._timeout,
            transport=self._transport,
            follow_redirects=True,
        ) as client:
            for attempt in range(attempts):
                try:
                    response = await client.request(
                        method=method,
                        url=target_url,
                        headers=req_headers,
                        json=json,
                        params=params,
                    )
                    if response.status_code in RETRYABLE_STATUS_CODES:
                        self.breaker.record_failure()
                        if attempt < attempts - 1:
                            await asyncio.sleep(0.2 * (2**attempt) + random.uniform(0.0, 0.1))
                            continue
                        return response
                    self.breaker.record_success()
                    return response
                except (httpx.TimeoutException, httpx.TransportError) as exc:
                    last_exc = exc
                    self.breaker.record_failure()
                    logger.warning(
                        "HTTP %s %s%s failed (attempt %d/%d): %s",
                        method,
                        self.base_url,
                        path,
                        attempt + 1,
                        attempts,
                        type(exc).__name__,
                    )
                    if attempt < attempts - 1:
                        await asyncio.sleep(0.2 * (2**attempt) + random.uniform(0.0, 0.1))

        raise ServiceUnavailableError(
            f"Upstream service unreachable: {type(last_exc).__name__ if last_exc else 'unknown'}",
            code="UPSTREAM_UNAVAILABLE",
        )
