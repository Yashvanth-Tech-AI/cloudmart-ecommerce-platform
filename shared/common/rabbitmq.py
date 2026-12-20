"""RabbitMQ durable topic publisher & idempotent retry/DLQ consumer built on aio-pika."""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime, timezone
from typing import Any

from ecommerce_shared.logging.logger import get_correlation_id

logger = logging.getLogger("ecommerce.rabbitmq")


class RabbitMQPublisher:
    """Publishes durable JSON domain events with publisher confirms enabled."""

    def __init__(self, amqp_url: str | None, exchange_name: str = "ecommerce.events") -> None:
        self.amqp_url = amqp_url
        self.exchange_name = exchange_name
        self._connection: Any = None
        self._channel: Any = None
        self._exchange: Any = None

    async def connect(self) -> bool:
        if not self.amqp_url:
            return False
        try:
            import aio_pika

            self._connection = await aio_pika.connect_robust(self.amqp_url, timeout=5)
            self._channel = await self._connection.channel(publisher_confirms=True)
            self._exchange = await self._channel.declare_exchange(
                self.exchange_name,
                aio_pika.ExchangeType.TOPIC,
                durable=True,
            )
            logger.info("Connected RabbitMQ publisher to exchange '%s'", self.exchange_name)
            return True
        except Exception as exc:
            logger.warning("RabbitMQ publisher unavailable: %s", exc)
            return False

    async def publish(
        self,
        routing_key: str,
        payload: dict[str, Any],
        *,
        event_id: str | None = None,
        correlation_id: str | None = None,
    ) -> bool:
        if not self.amqp_url:
            return False
        if self._exchange is None:
            connected = await self.connect()
            if not connected:
                return False

        import aio_pika

        eid = event_id or str(uuid.uuid4())
        cid = correlation_id or get_correlation_id() or str(uuid.uuid4())
        envelope = {
            "event_id": eid,
            "event_type": routing_key,
            "occurred_at": datetime.now(timezone.utc).isoformat(),
            "correlation_id": cid,
            "data": payload,
        }
        message = aio_pika.Message(
            body=json.dumps(envelope, default=str).encode("utf-8"),
            content_type="application/json",
            delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
            message_id=eid,
            correlation_id=cid,
        )
        await self._exchange.publish(message, routing_key=routing_key, timeout=5)
        return True

    async def close(self) -> None:
        if self._connection is not None:
            try:
                await self._connection.close()
            except Exception:
                pass
            self._connection = None
            self._channel = None
            self._exchange = None


class RabbitMQConsumer:
    """Durable queue consumer with retry TTL queue and Dead-Letter Queue (DLQ)."""

    def __init__(
        self,
        amqp_url: str | None,
        *,
        exchange_name: str = "ecommerce.events",
        queue_name: str,
        binding_keys: list[str],
        prefetch_count: int = 10,
        max_retries: int = 3,
        retry_ttl_ms: int = 30000,
    ) -> None:
        self.amqp_url = amqp_url
        self.exchange_name = exchange_name
        self.queue_name = queue_name
        self.binding_keys = binding_keys
        self.prefetch_count = prefetch_count
        self.max_retries = max_retries
        self.retry_ttl_ms = retry_ttl_ms
        self._connection: Any = None
        self._channel: Any = None
        self.is_connected: bool = False

    async def start(self, handler: Callable[[dict[str, Any]], Awaitable[None]]) -> bool:
        if not self.amqp_url:
            return False
        try:
            import aio_pika

            self._connection = await aio_pika.connect_robust(self.amqp_url, timeout=5)
            self._channel = await self._connection.channel()
            await self._channel.set_qos(prefetch_count=self.prefetch_count)

            main_exchange = await self._channel.declare_exchange(
                self.exchange_name, aio_pika.ExchangeType.TOPIC, durable=True
            )
            dlx = await self._channel.declare_exchange(
                "ecommerce.dlx", aio_pika.ExchangeType.DIRECT, durable=True
            )
            retry_exchange = await self._channel.declare_exchange(
                "ecommerce.retry", aio_pika.ExchangeType.DIRECT, durable=True
            )

            dlq_name = f"{self.queue_name.removesuffix('.q')}.dlq"
            retry_q_name = f"{self.queue_name.removesuffix('.q')}.retry.q"

            dlq = await self._channel.declare_queue(dlq_name, durable=True)
            await dlq.bind(dlx, routing_key=dlq_name)

            retry_q = await self._channel.declare_queue(
                retry_q_name,
                durable=True,
                arguments={
                    "x-message-ttl": self.retry_ttl_ms,
                    "x-dead-letter-exchange": "",
                    "x-dead-letter-routing-key": self.queue_name,
                },
            )
            await retry_q.bind(retry_exchange, routing_key=retry_q_name)

            main_q = await self._channel.declare_queue(
                self.queue_name,
                durable=True,
                arguments={
                    "x-dead-letter-exchange": "ecommerce.dlx",
                    "x-dead-letter-routing-key": dlq_name,
                },
            )
            for key in self.binding_keys:
                await main_q.bind(main_exchange, routing_key=key)

            async def _on_message(message: Any) -> None:
                try:
                    event = json.loads(message.body.decode("utf-8"))
                    await handler(event)
                    await message.ack()
                except Exception as exc:
                    retry_count = int((message.headers or {}).get("x-retry-count", 0))
                    logger.warning(
                        "Failed processing message %s on %s (retry %d/%d): %s",
                        message.message_id,
                        self.queue_name,
                        retry_count,
                        self.max_retries,
                        exc,
                    )
                    if retry_count < self.max_retries:
                        new_headers = dict(message.headers or {})
                        new_headers["x-retry-count"] = retry_count + 1
                        await retry_exchange.publish(
                            aio_pika.Message(
                                body=message.body,
                                content_type=message.content_type,
                                delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
                                message_id=message.message_id,
                                correlation_id=message.correlation_id,
                                headers=new_headers,
                            ),
                            routing_key=retry_q_name,
                        )
                        await message.ack()
                    else:
                        # Exhausted retries -> dead-letter without requeue
                        await message.reject(requeue=False)

            await main_q.consume(_on_message)
            self.is_connected = True
            logger.info("Started RabbitMQ consumer on queue '%s'", self.queue_name)
            return True
        except Exception as exc:
            self.is_connected = False
            logger.warning("RabbitMQ consumer could not start for '%s': %s", self.queue_name, exc)
            return False

    async def close(self) -> None:
        self.is_connected = False
        if self._connection is not None:
            try:
                await self._connection.close()
            except Exception:
                pass
            self._connection = None
