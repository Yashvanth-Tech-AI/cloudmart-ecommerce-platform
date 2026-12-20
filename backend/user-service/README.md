# User Service (`:8002`)

Independent FastAPI microservice owning customer profiles, contact details, and shipping addresses in `user_db`. Consumes `auth.user.registered` idempotently from RabbitMQ and lazily initializes profiles on first access.

## Endpoints
- `GET /api/users/me`
- `GET /api/users/{user_id}`
- `PUT /api/users/{user_id}`
- `DELETE /api/users/{user_id}`
- `POST /api/users/addresses`
- `GET /api/users/addresses`
- `PUT /api/users/addresses/{address_id}`
- `DELETE /api/users/addresses/{address_id}`
- `GET /health`, `/health/live`, `/health/ready`, `/metrics`, `/docs`
