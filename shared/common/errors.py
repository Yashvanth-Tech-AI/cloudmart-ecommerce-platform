"""Standardized exception hierarchy and safe FastAPI error handlers."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from ecommerce_shared.logging.logger import get_correlation_id

logger = logging.getLogger("ecommerce.errors")


class AppError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


class BadRequestError(AppError):
    def __init__(self, message: str, code: str = "BAD_REQUEST", details: dict[str, Any] | None = None) -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_400_BAD_REQUEST, details=details)


class UnauthorizedError(AppError):
    def __init__(self, message: str = "Authentication required.", code: str = "UNAUTHORIZED") -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_401_UNAUTHORIZED)


class ForbiddenError(AppError):
    def __init__(self, message: str = "Insufficient permissions.", code: str = "FORBIDDEN") -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_403_FORBIDDEN)


class NotFoundError(AppError):
    def __init__(self, message: str = "Resource not found.", code: str = "NOT_FOUND") -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_404_NOT_FOUND)


class ConflictError(AppError):
    def __init__(self, message: str, code: str = "CONFLICT", details: dict[str, Any] | None = None) -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_409_CONFLICT, details=details)


class PaymentRequiredError(AppError):
    def __init__(self, message: str, code: str = "PAYMENT_FAILED", details: dict[str, Any] | None = None) -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_402_PAYMENT_REQUIRED, details=details)


class RateLimitError(AppError):
    def __init__(self, message: str = "Too many requests. Please try again later.", code: str = "RATE_LIMITED") -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_429_TOO_MANY_REQUESTS)


class ServiceUnavailableError(AppError):
    def __init__(self, message: str = "Downstream service temporarily unavailable.", code: str = "SERVICE_UNAVAILABLE") -> None:
        super().__init__(code=code, message=message, status_code=status.HTTP_503_SERVICE_UNAVAILABLE)


def _envelope(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "error": {
            "code": code,
            "message": message,
            "correlation_id": get_correlation_id(),
            "details": details or {},
        }
    }


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=_envelope(exc.code, exc.message, exc.details),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        sanitized = [
            {
                "field": ".".join(str(part) for part in err.get("loc", [])),
                "message": err.get("msg", "Invalid input"),
                "type": err.get("type", "value_error"),
            }
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content=_envelope("VALIDATION_ERROR", "Request validation failed.", {"fields": sanitized}),
        )

    @app.exception_handler(Exception)
    async def handle_unhandled_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled exception on %s %s: %s", request.method, request.url.path, type(exc).__name__)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=_envelope("INTERNAL_ERROR", "An unexpected internal error occurred."),
        )
