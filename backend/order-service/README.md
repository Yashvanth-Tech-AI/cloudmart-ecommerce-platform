# Order Service (`:8005`)

Independent FastAPI microservice orchestrating safe checkout via the **Saga pattern**, **Idempotency-Key** enforcement, compensating inventory release, refund initiation on cancellation, and **Transactional Outbox** RabbitMQ publishing in `order_db`.

## Endpoints
- `POST /api/orders` (Idempotent Checkout Saga)
- `GET /api/orders` (Read Replica eligible; Admin `?all=true`)
- `GET /api/orders/{order_id}` (Primary read-after-write)
- `POST /api/orders/{order_id}/cancel` (Releases inventory & refunds payment)
- `GET /api/orders/{order_id}/status` (Tracking timeline)
- `PATCH /api/orders/{order_id}/status` (Admin fulfillment transitions)
