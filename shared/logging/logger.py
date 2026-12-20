"""Structured JSON logger with automatic secret redaction and correlation ID context."""

from __future__ import annotations

import contextvars
import json
import logging
import re
import sys
from datetime import datetime, timezone
from typing import Any

_correlation_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("correlation_id", default="")

_SECRET_PATTERN = re.compile(
    r"(?i)(password|passwd|secret|token|authorization|cvv|card_number|api_key)\s*[:=]\s*[^\s,;\"']+"
)


def set_correlation_id(cid: str) -> contextvars.Token[str]:
    return _correlation_id_ctx.set(cid)


def reset_correlation_id(token: contextvars.Token[str]) -> None:
    _correlation_id_ctx.reset(token)


def get_correlation_id() -> str:
    return _correlation_id_ctx.get()


def redact_secrets(text: str) -> str:
    return _SECRET_PATTERN.sub(r"\1=[REDACTED]", text)


class JsonLogFormatter(logging.Formatter):
    def __init__(self, service_name: str) -> None:
        super().__init__()
        self.service_name = service_name

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "service": self.service_name,
            "logger": record.name,
            "correlation_id": get_correlation_id() or None,
            "message": redact_secrets(record.getMessage()),
        }
        if record.exc_info:
            payload["exception"] = redact_secrets(self.formatException(record.exc_info))
        return json.dumps(payload, default=str)


def configure_logging(service_name: str, level: str = "INFO", json_format: bool = True) -> None:
    root = logging.getLogger()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    handler = logging.StreamHandler(sys.stdout)
    if json_format:
        handler.setFormatter(JsonLogFormatter(service_name))
    else:
        handler.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)s [%(name)s] %(message)s")
        )
    root.handlers = [handler]
