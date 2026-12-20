# Inventory Service (`:8006`)

Independent FastAPI microservice owning authoritative stock counts, atomic reservations (`SELECT ... FOR UPDATE`), compensating releases, and low-stock RabbitMQ alerts in `inventory_db`. All reads & writes route strictly to PostgreSQL Primary (`:6432`) to prevent overselling.

## Endpoints
- `GET /api/inventory/low-stock` (Admin)
- `GET /api/inventory/{product_id}`
- `PUT /api/inventory/{product_id}` (Admin)
- `POST /api/inventory/reserve` (Internal service token or Admin; idempotent per `order_id`)
- `POST /api/inventory/release` (Internal service token or Admin; idempotent per `order_id`)
- `GET /api/inventory` (Admin list all inventory records)
