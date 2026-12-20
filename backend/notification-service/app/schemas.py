"""Pydantic v2 schemas for Notification Service."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class SendEmailRequest(BaseModel):
    recipient: EmailStr
    subject: str = Field(min_length=1, max_length=255)
    template_name: str = Field(default="transactional", max_length=80)
    body_text: str = Field(min_length=1)
    body_html: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class DomainEventRequest(BaseModel):
    event_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    event_type: str = Field(min_length=3, max_length=100)
    correlation_id: str | None = None
    data: dict[str, Any] = Field(default_factory=dict)


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    event_id: uuid.UUID | None = None
    channel: str
    recipient: str
    subject: str
    template_name: str
    status: str
    attempts: int
    last_error: str | None = None
    sent_at: datetime | None = None
    created_at: datetime
