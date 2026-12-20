# 01. Central API Contracts & Endpoint Catalog

## 1. Global API Conventions

### Path Prefix Compatibility (Direct vs. Internal ALB)
Every FastAPI microservice mounts its resource routes under `/api/<resource>` (matching the Internal ALB path-based routing rules) **and** exposes direct aliases at `/<resource>` for direct service-to-service or local calls.

### Standard Operational Endpoints (Exposed by ALL 8 Microservices)
| Endpoint | Method | Auth | Purpose |
| :--- | :---: | :--- | :--- |
| `/health` | `GET` | Public (VPC) | Summary health payload (`service`, `status`, `version`, `timestamp`) |
| `/health/live` | `GET` | Public (VPC) | Liveness probe (process event loop responsive — no DB check) |
| `/health/ready` | `GET` | Public (VPC) | Readiness probe (verifies PostgreSQL connectivity; ALB target group check) |
| `/metrics` | `GET` | VPC (Monitoring SG) | Prometheus metrics exposition |
| `/docs` / `/openapi.json` | `GET` | VPC | Interactive Swagger UI & OpenAPI 3.1 JSON spec |

### Standard Headers
- `Authorization: Bearer <access_token>` — RS256-signed JWT containing `sub` (UUID user_id), `email`, `role` (`customer` | `admin`), `jti`, `iat`, `exp`, `iss`, `aud`.
- `X-Correlation-ID: <uuid>` — Propagated across all HTTP hops and RabbitMQ events; generated automatically if omitted.
- `Idempotency-Key: <uuid>` — Required/supported on `POST /orders` and `POST /payments/initiate` to guarantee safe retries.
- `X-Internal-Service-Token: <token>` — Required on internal-only endpoints (`POST /inventory/reserve`, `POST /inventory/release`, `POST /notifications/events`).

### Standard Error Envelope
All services return consistent, safe error payloads (never leaking stack traces, SQL errors, or secrets):
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Requested quantity exceeds available inventory.",
    "correlation_id": "8b7d4c0e-6a4b-4b65-a1c1-90f35df19a11",
    "details": {}
  }
}
```

### Standard HTTP Error Codes
- `400 Bad Request` — Business rule violation or malformed header.
- `401 Unauthorized` — Missing, expired, revoked, or invalid JWT.
- `403 Forbidden` — Authenticated user lacks required role (`admin`) or resource ownership.
- `404 Not Found` — Entity does not exist.
- `409 Conflict` — Duplicate email/SKU, insufficient stock, or invalid state transition.
- `422 Unprocessable Entity` — Pydantic input validation failure.
- `429 Too Many Requests` — Rate limit / brute-force lockout exceeded.
- `502 / 503 / 504` — Downstream service unavailable or circuit breaker open.

---

## 2. Service-by-Service API Specifications

### A. Authentication Service (`:8001` | Internal ALB: `/api/auth/*`)

| Method | Path | Auth / Role | Summary | Success |
| :--- | :--- | :--- | :--- | :---: |
| `POST` | `/auth/register` | Public | Register customer account (Argon2id hash), emit `auth.user.registered` | `201` |
| `POST` | `/auth/login` | Public | Authenticate with brute-force lockout, issue access + refresh tokens | `200` |
| `POST` | `/auth/logout` | Authenticated | Revoke refresh token family & blacklist current session | `200` |
| `POST` | `/auth/refresh` | Refresh Token | Rotate refresh token (reuse detection revokes entire family) | `200` |
| `POST` | `/auth/forgot-password` | Public | Generate hashed one-time reset token (constant-time non-enumerating response) | `202` |
| `POST` | `/auth/reset-password` | Public (Token) | Verify reset token, update Argon2id password, revoke active sessions | `200` |
| `GET` | `/auth/me` | Authenticated | Return current authenticated identity (`user_id`, `email`, `role`, `is_active`) | `200` |
| `PATCH` | `/auth/users/{user_id}/status` | `admin` | Activate or deactivate an account | `200` |

**Example `curl` (Login):**
```bash
curl -sS -X POST "http://internal-ecommerce-alb.internal.local/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"customer@example.com","password":"StrongPassword!23"}'
```

---

### B. User Service (`:8002` | Internal ALB: `/api/users/*`)
> **Route Ordering Rule:** `/users/me` and `/users/addresses*` MUST be registered before `/users/{user_id}`.

| Method | Path | Auth / Role | Summary | Success |
| :--- | :--- | :--- | :--- | :---: |
| `GET` | `/users/me` | Authenticated | Get (or lazily initialize) current user's profile | `200` |
| `GET` | `/users/{user_id}` | Owner or `admin` | Fetch user profile by UUID | `200` |
| `PUT` | `/users/{user_id}` | Owner or `admin` | Update name, phone, preferences | `200` |
| `DELETE` | `/users/{user_id}` | Owner or `admin` | Soft-delete user profile | `204` |
| `POST` | `/users/addresses` | Authenticated | Add shipping/billing address (supports `is_default`) | `201` |
| `GET` | `/users/addresses` | Authenticated | List current user's saved addresses | `200` |
| `PUT` | `/users/addresses/{address_id}` | Owner | Update an address | `200` |
| `DELETE` | `/users/addresses/{address_id}` | Owner | Delete an address | `204` |

**Example `curl` (Add Address):**
```bash
curl -sS -X POST "http://internal-ecommerce-alb.internal.local/api/users/addresses" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"full_name":"Jane Doe","line1":"100 Cloud Way","city":"Seattle","state":"WA","postal_code":"98101","country":"US","is_default":true}'
```

---

### C. Product Service (`:8003` | Internal ALB: `/api/products/*`)
> **Route Ordering Rule:** `/products/categories`, `/products/search`, `/products/featured` MUST be registered before `/products/{product_id}`.

| Method | Path | Auth / Role | Caching | Summary | Success |
| :--- | :--- | :--- | :---: | :--- | :---: |
| `GET` | `/products` | Public | Redis (5m) | Paginated catalog with category/price/sort filters | `200` |
| `GET` | `/products/categories` | Public | Redis (15m) | List active categories with product counts | `200` |
| `GET` | `/products/search` | Public | Bypass/Short | Full-text & keyword search (`q`, `category`, `min_price`, `max_price`) | `200` |
| `GET` | `/products/featured` | Public | Redis (5m) | Featured/promoted storefront products | `200` |
| `GET` | `/products/{product_id}` | Public | Redis (5m) | Full product details, specs, image gallery | `200` |
| `POST` | `/products` | **`admin` only** | Invalidate | Create product (and optional new category) | `201` |
| `PUT` | `/products/{product_id}` | **`admin` only** | Invalidate | Update product fields, pricing, status | `200` |
| `DELETE` | `/products/{product_id}` | **`admin` only** | Invalidate | Soft-delete / archive product | `204` |

**Example `curl` (List Featured Products):**
```bash
curl -sS "http://internal-ecommerce-alb.internal.local/api/products/featured"
```

---

### D. Cart Service (`:8004` | Internal ALB: `/api/cart/*`)

| Method | Path | Auth / Role | Summary | Success |
| :--- | :--- | :--- | :--- | :---: |
| `POST` | `/cart/items` | Authenticated | Add product to cart (validates product & price via Product Service + stock via Inventory Service) | `201` |
| `GET` | `/cart` | Authenticated | Retrieve cart items with live subtotal, estimated tax, shipping, and grand total | `200` |
| `PUT` | `/cart/items/{item_id}` | Authenticated | Update quantity (or remove if `quantity == 0`) | `200` |
| `DELETE` | `/cart/items/{item_id}` | Authenticated | Remove specific line item from cart | `200` |
| `DELETE` | `/cart` | Authenticated | Clear entire cart (also callable by Order Service with user JWT during checkout) | `204` |

---

### E. Order Service (`:8005` | Internal ALB: `/api/orders/*`)

| Method | Path | Auth / Role | Summary | Success |
| :--- | :--- | :--- | :--- | :---: |
| `POST` | `/orders` | Authenticated | Execute idempotent Checkout Saga (`Idempotency-Key` header): validate cart/address -> reserve inventory -> initiate & confirm payment -> outbox event -> clear cart | `201` |
| `GET` | `/orders` | Authenticated | List orders (customers see own orders; `admin` can filter all orders via `?all=true&status=...`) | `200` |
| `GET` | `/orders/{order_id}` | Owner or `admin` | Detailed order view with line items, shipping snapshot, and payment ref | `200` |
| `POST` | `/orders/{order_id}/cancel` | Owner or `admin` | Cancel eligible order, release inventory, initiate refund if paid, emit `order.cancelled` | `200` |
| `GET` | `/orders/{order_id}/status` | Owner or `admin` | Order tracking timeline & status history events | `200` |
| `PATCH` | `/orders/{order_id}/status` | **`admin` only** | Admin fulfillment progression (`CONFIRMED -> PROCESSING -> SHIPPED -> DELIVERED`) | `200` |

**Example `curl` (Idempotent Checkout):**
```bash
curl -sS -X POST "http://internal-ecommerce-alb.internal.local/api/orders" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Idempotency-Key: 2f4a9b61-6f35-44c8-941a-e63a9ec5f012" \
  -H "Content-Type: application/json" \
  -d '{"shipping_address":{"full_name":"Jane Doe","line1":"100 Cloud Way","city":"Seattle","state":"WA","postal_code":"98101","country":"US"},"payment_method":"mock_card","mock_payment_outcome":"succeed"}'
```

---

### F. Inventory Service (`:8006` | Internal ALB: `/api/inventory/*`)
> **Route Ordering Rule:** `/inventory/low-stock`, `/inventory/reserve`, `/inventory/release` MUST be registered before `/inventory/{product_id}`.

| Method | Path | Auth / Role | Summary | Success |
| :--- | :--- | :--- | :--- | :---: |
| `GET` | `/inventory/low-stock` | **`admin` only** | List products where `available_qty <= reorder_threshold` | `200` |
| `GET` | `/inventory/{product_id}` | Public / Internal | Fetch stock (`quantity_on_hand`, `quantity_reserved`, `quantity_available`, `in_stock`) | `200` |
| `PUT` | `/inventory/{product_id}` | **`admin` only** | Upsert/adjust stock levels & low-stock threshold (emits `inventory.low_stock` if breached) | `200` |
| `POST` | `/inventory/reserve` | Internal Token or `admin` | Atomically reserve items for an `order_id` (`SELECT ... FOR UPDATE`; idempotent per `order_id`) | `200` |
| `POST` | `/inventory/release` | Internal Token or `admin` | Compensating action: release reserved stock for an `order_id` (idempotent) | `200` |

---

### G. Payment Service (`:8007` | Internal ALB: `/api/payments/*`)
> **PCI Safety:** Never accepts or stores raw PAN/card numbers, CVV, or bank credentials. Only accepts mock tokenized descriptors (e.g., `payment_method="mock_card"`, optional `card_last4="4242"`).

| Method | Path | Auth / Role | Summary | Success |
| :--- | :--- | :--- | :--- | :---: |
| `POST` | `/payments/initiate` | Authenticated / Internal | Create `PENDING` payment transaction (`Idempotency-Key` enforced) | `201` |
| `GET` | `/payments/{payment_id}` | Owner or `admin` | Fetch payment status, provider reference, and state history | `200` |
| `POST` | `/payments/{payment_id}/confirm` | Authenticated / Internal | Confirm mock payment (`CONFIRMED` or `FAILED`), write outbox event | `200` |
| `POST` | `/payments/{payment_id}/refund` | Owner (via cancel) or `admin` | Refund a `CONFIRMED` payment (`REFUNDED`), write outbox event | `200` |

---

### H. Notification Service (`:8008` | Internal ALB: `/api/notifications/*`)

| Method | Path | Auth / Role | Summary | Success |
| :--- | :--- | :--- | :--- | :---: |
| `POST` | `/notifications/email` | Internal Token or `admin` | Queue/send transactional email and persist delivery record | `202` |
| `POST` | `/notifications/events` | Internal Token or `admin` | Ingest domain notification event (fallback HTTP path alongside RabbitMQ) | `202` |
| `GET` | `/notifications/health` | Public (VPC) | Notification service health + RabbitMQ consumer status + SMTP config status | `200` |
| `GET` | `/notifications` | **`admin` only** | Audit log of sent/failed notifications for troubleshooting | `200` |
