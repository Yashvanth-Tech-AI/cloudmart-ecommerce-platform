# Payment Service (`:8007`)

Independent FastAPI microservice handling idempotent mock payment initiation, confirmation, failure tracking, refunds, and Transactional Outbox event publishing in `payment_db`. Rejects raw card numbers/CVVs (`extra="forbid"`).

## Endpoints
- `POST /api/payments/initiate`
- `GET /api/payments/{payment_id}`
- `POST /api/payments/{payment_id}/confirm`
- `POST /api/payments/{payment_id}/refund`
