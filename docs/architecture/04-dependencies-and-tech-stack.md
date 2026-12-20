# 04. Technology Stack & Dependency Matrix

All target EC2 servers run **Ubuntu 24.04 LTS (Noble Numbat)** on x86_64 (or ARM64 Graviton with matching package repos).

---

## 1. Platform & Runtime Versions

| Layer | Component | Target Version | Notes |
| :--- | :--- | :--- | :--- |
| **Operating System** | Ubuntu Server LTS | `24.04 LTS` | Default Python 3.12, systemd 255, OpenSSL 3.0 |
| **Frontend Runtime** | Node.js | `22.x LTS` (or `20.x LTS`) | Installed via NodeSource on Web EC2 |
| **Frontend Framework** | Next.js / React / TypeScript | Next.js `15.x`, React `19.x`, TypeScript `5.x`, Tailwind CSS `3.4.x` | App Router, Server Components, BFF Route Handlers |
| **Web Reverse Proxy** | Nginx | `1.24.x` (Ubuntu 24.04 repo) | Reverse proxy, security headers, rate limiting, `/healthz` |
| **Backend Runtime** | Python | `3.12.x` (compatible with `3.13.x` locally) | Dedicated virtualenv per microservice (`/opt/ecommerce/<svc>/.venv`) |
| **Database Engine** | PostgreSQL | `16.x` (PGDG apt repo) | Consistent PostgreSQL 16 across Primary and all Replicas |
| **Database HA** | Patroni + etcd | Patroni `3.3.x` / `4.0.x`, etcd `3.5.x` | Distributed leader election + automated failover |
| **DB Routing & Pooling** | HAProxy + PgBouncer | HAProxy `2.8.x+`, PgBouncer `1.22.x+` | Patroni REST HTTP health checks + transaction pooling |
| **Backup & PITR** | pgBackRest | `2.52.x+` (PGDG apt repo) | Continuous WAL archiving + encrypted S3 full/diff/incr backups |
| **Caching** | Redis | `7.2.x` | Password-protected, `maxmemory-policy allkeys-lru` |
| **Message Broker** | RabbitMQ + Erlang | RabbitMQ `3.13.x` / `4.0.x` | Durable topic exchanges, dead-letter exchanges, Prometheus plugin |
| **Monitoring Stack** | Prometheus / Grafana / Alertmanager | Prometheus `2.54+`, Grafana `11.x`, Alertmanager `0.27+` | Plus Node, PostgreSQL, Redis, PgBouncer, and RabbitMQ exporters |

---

## 2. Shared Python Dependencies (`shared/` & Microservices)

| Package | Version Spec | Purpose |
| :--- | :--- | :--- |
| `fastapi` | `>=0.115.0,<1.0.0` | Async web framework, OpenAPI 3.1, Swagger UI |
| `uvicorn[standard]` | `>=0.32.0,<1.0.0` | ASGI server managed by systemd |
| `pydantic` | `>=2.9.0,<3.0.0` | Strict request/response validation & schema serialization |
| `pydantic-settings` | `>=2.6.0,<3.0.0` | Strongly typed environment configuration loading |
| `email-validator` | `>=2.2.0,<3.0.0` | RFC-compliant email validation for Pydantic `EmailStr` |
| `sqlalchemy` | `>=2.0.35,<2.1.0` | SQLAlchemy 2.x ORM & Core (async + sync engines) |
| `alembic` | `>=1.13.3,<2.0.0` | Per-service schema migration management |
| `psycopg[binary]` | `>=3.2.3,<4.0.0` | PostgreSQL 16 driver (sync + async) with `prepare_threshold=None` for PgBouncer compatibility |
| `httpx` | `>=0.27.2,<1.0.0` | Async HTTP client for inter-service REST calls (timeouts, retries, circuit breaker) |
| `PyJWT[crypto]` | `>=2.9.0,<3.0.0` | RS256 JWT signing (`auth-service`) and verification (all services) |
| `argon2-cffi` | `>=23.1.0,<24.0.0` | OWASP-recommended Argon2id password hashing (`auth-service`) |
| `redis` | `>=5.2.0,<6.0.0` | Async Redis client (`product-service`, `auth-service` rate limiting) |
| `aio-pika` | `>=9.4.3,<10.0.0` | Async AMQP 0-9-1 client with publisher confirms, DLQ, and auto-reconnect |
| `prometheus-client` | `>=0.21.0,<1.0.0` | Custom metrics (HTTP latency/errors, cache hits, outbox lag, auth failures) |
| `aiosmtplib` | `>=3.0.2,<4.0.0` | Async SMTP/STARTTLS delivery (`notification-service`) |

---

## 3. Testing & Quality Assurance Dependencies

| Package | Purpose |
| :--- | :--- |
| `pytest` + `pytest-asyncio` | Async unit, integration, and end-to-end test execution |
| `aiosqlite` | Fast in-memory async database backend for isolated unit tests when local PostgreSQL is absent |
| `asgi-lifespan` | FastAPI lifespan testing without live sockets |
| `respx` | Deterministic HTTPX mocking for inter-service circuit-breaker and Saga compensation tests |
| `ruff` | Fast linting and import/style verification |

---

## 4. Per-Service Dependency Isolation Matrix

To keep each microservice lean and minimize attack surface, optional dependencies are only installed where needed:

| Service | `sqlalchemy` + `psycopg` + `alembic` | `PyJWT[crypto]` | `argon2-cffi` | `redis` | `aio-pika` | `httpx` | `aiosmtplib` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `auth-service` | Yes | Sign + Verify | **Yes** | Optional (rate-limit) | Publish | No | No |
| `user-service` | Yes | Verify only | No | No | Consume | No | No |
| `product-service` | Yes | Verify only | No | **Yes** | Publish | No | No |
| `cart-service` | Yes | Verify only | No | No | No | **Yes** | No |
| `order-service` | Yes | Verify only | No | No | Publish (Outbox) | **Yes** | No |
| `inventory-service` | Yes | Verify only | No | No | Publish | No | No |
| `payment-service` | Yes | Verify only | No | No | Publish (Outbox) | No | No |
| `notification-service` | Yes | Verify only | No | No | **Consume** | No | **Yes** |
