# Notification Service (`:8008`)

Independent FastAPI microservice consuming asynchronous domain events from RabbitMQ (`notification.events.q` with retry/DLQ and idempotent `processed_events` deduplication) and delivering transactional emails via AWS SES / SMTP.

## Endpoints
- `POST /api/notifications/email` (Internal service token or Admin)
- `POST /api/notifications/events` (Internal service token or Admin)
- `GET /api/notifications/health`
- `GET /api/notifications` (Admin audit log)
