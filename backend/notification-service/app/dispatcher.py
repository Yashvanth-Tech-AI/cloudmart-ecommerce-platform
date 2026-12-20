"""Template renderer, async SMTP/SES delivery, and idempotent domain event processor."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Any

from prometheus_client import Counter
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.logging.logger import get_correlation_id

from .config import NotificationSettings
from .models import Notification, ProcessedEvent

logger = logging.getLogger("notification-service.dispatcher")

NOTIFICATIONS_SENT_TOTAL = Counter(
    "ecommerce_notifications_total",
    "Notifications processed by template and status",
    ["template", "status"],
)


def render_domain_event(event_type: str, data: dict[str, Any], ops_email: str) -> tuple[str, str, str, str] | None:
    """Return (recipient, subject, template_name, body_text) for supported domain events."""
    if event_type == "auth.user.registered":
        email = data.get("email")
        if not email:
            return None
        name = f"{data.get('first_name', '')} {data.get('last_name', '')}".strip() or "Customer"
        return (
            email,
            "Welcome to CloudMart!",
            "welcome_registration",
            f"Hi {name},\n\nWelcome to CloudMart! Your account ({email}) is ready.\n\nHappy shopping,\nCloudMart Team",
        )

    if event_type == "auth.password.reset_requested":
        email = data.get("email")
        if not email:
            return None
        mins = data.get("expires_in_minutes", 30)
        return (
            email,
            "CloudMart Password Reset Instructions",
            "password_reset",
            f"A password reset was requested for your account. Your reset token expires in {mins} minutes. "
            "If you did not request this, you can safely ignore this email.",
        )

    if event_type == "order.confirmed":
        email = data.get("email")
        if not email:
            return None
        total = int(data.get("total_cents", 0)) / 100.0
        order_no = data.get("order_number", data.get("order_id"))
        return (
            email,
            f"Order Confirmed: {order_no}",
            "order_confirmation",
            f"Thank you for your order {order_no}! Total charged: ${total:,.2f} {data.get('currency', 'USD')}. "
            "We will email you as soon as your items ship.",
        )

    if event_type == "order.shipped":
        email = data.get("email")
        if not email:
            return None
        order_no = data.get("order_number", data.get("order_id"))
        tracking = data.get("tracking_number", "N/A")
        return (
            email,
            f"Your Order {order_no} Has Shipped!",
            "order_shipped",
            f"Good news! Your order {order_no} has shipped. Tracking number: {tracking}.",
        )

    if event_type == "order.cancelled":
        email = data.get("email")
        if not email:
            return None
        order_no = data.get("order_number", data.get("order_id"))
        return (
            email,
            f"Order Cancelled: {order_no}",
            "order_cancelled",
            f"Your order {order_no} has been cancelled. Reason: {data.get('reason', 'Requested')}. "
            "Any captured payment will be refunded automatically.",
        )

    if event_type == "payment.confirmed":
        email = data.get("email")
        if not email:
            return None
        amount = int(data.get("amount_cents", 0)) / 100.0
        return (
            email,
            "Payment Receipt - CloudMart",
            "payment_confirmed",
            f"We received your payment of ${amount:,.2f} {data.get('currency', 'USD')} for order {data.get('order_id')}.",
        )

    if event_type == "payment.failed":
        email = data.get("email")
        if not email:
            return None
        return (
            email,
            "Payment Failed - Action Required",
            "payment_failed",
            f"Your payment for order {data.get('order_id')} could not be processed ({data.get('failure_code', 'DECLINED')}). "
            "Reserved inventory has been released.",
        )

    if event_type == "payment.refunded":
        email = data.get("email")
        if not email:
            return None
        amount = int(data.get("refund_amount_cents", 0)) / 100.0
        return (
            email,
            "Refund Processed - CloudMart",
            "payment_refunded",
            f"A refund of ${amount:,.2f} {data.get('currency', 'USD')} has been processed for order {data.get('order_id')}.",
        )

    if event_type == "inventory.low_stock":
        sku = data.get("sku", "UNKNOWN")
        avail = data.get("quantity_available", 0)
        threshold = data.get("reorder_threshold", 0)
        return (
            ops_email,
            f"[ALERT] Low Stock for SKU {sku} ({avail} left)",
            "inventory_low_stock",
            f"Inventory alert: SKU {sku} (product {data.get('product_id')}) has {avail} available units "
            f"(reorder threshold: {threshold}). Please replenish stock.",
        )

    return None


class NotificationDispatcher:
    def __init__(self, settings: NotificationSettings) -> None:
        self.settings = settings

    async def _deliver_email(self, recipient: str, subject: str, body_text: str, body_html: str | None) -> None:
        if self.settings.email_provider.lower() != "smtp":
            logger.info("Simulated email delivery to=%s subject=%r", recipient, subject)
            return

        import aiosmtplib

        msg = EmailMessage()
        msg["From"] = f"{self.settings.email_from_name} <{self.settings.email_from_address}>"
        msg["To"] = recipient
        msg["Subject"] = subject
        msg.set_content(body_text)
        if body_html:
            msg.add_alternative(body_html, subtype="html")

        await aiosmtplib.send(
            msg,
            hostname=self.settings.smtp_host,
            port=self.settings.smtp_port,
            start_tls=self.settings.smtp_use_tls,
            username=self.settings.smtp_username,
            password=self.settings.smtp_password,
            timeout=10,
        )

    async def send_direct_email(
        self,
        session: AsyncSession,
        *,
        recipient: str,
        subject: str,
        template_name: str,
        body_text: str,
        body_html: str | None = None,
        event_id: uuid.UUID | None = None,
        correlation_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> Notification:
        row = Notification(
            event_id=event_id,
            channel="email",
            recipient=recipient,
            subject=subject,
            template_name=template_name,
            body_text=body_text,
            body_html=body_html,
            status="PENDING",
            attempts=1,
            correlation_id=correlation_id or get_correlation_id() or None,
            metadata_json=metadata or {},
        )
        session.add(row)
        await session.flush()

        try:
            await self._deliver_email(recipient, subject, body_text, body_html)
            row.status = "SENT"
            row.sent_at = datetime.now(timezone.utc)
            NOTIFICATIONS_SENT_TOTAL.labels(template=template_name, status="sent").inc()
        except Exception as exc:
            row.status = "FAILED"
            row.last_error = str(exc)[:500]
            NOTIFICATIONS_SENT_TOTAL.labels(template=template_name, status="failed").inc()
            logger.error("Email delivery failed for notification %s: %s", row.id, exc)

        await session.commit()
        await session.refresh(row)
        return row

    async def process_domain_event(self, session: AsyncSession, event: dict[str, Any]) -> Notification | None:
        raw_eid = event.get("event_id")
        event_id = uuid.UUID(str(raw_eid)) if raw_eid else uuid.uuid4()
        event_type = str(event.get("event_type", "unknown"))

        # Idempotent consumer check
        already = await session.get(ProcessedEvent, event_id)
        if already is not None:
            logger.info("Skipping already processed event %s (%s)", event_id, event_type)
            return None

        rendered = render_domain_event(
            event_type, event.get("data") or {}, self.settings.ops_alert_email
        )
        session.add(ProcessedEvent(event_id=event_id, event_type=event_type))

        if rendered is None:
            await session.commit()
            return None

        recipient, subject, template_name, body_text = rendered
        return await self.send_direct_email(
            session,
            recipient=recipient,
            subject=subject,
            template_name=template_name,
            body_text=body_text,
            event_id=event_id,
            correlation_id=event.get("correlation_id"),
            metadata={"event_type": event_type},
        )
