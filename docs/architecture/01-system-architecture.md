# 01. System & Microservices Architecture

## 1. High-Level Three-Tier Architecture

The platform enforces strict tier isolation across Presentation, Application, and Data layers. Public internet traffic terminates at the Public Application Load Balancer (ALB) and never directly reaches Web EC2 instances, Application microservices, Redis, RabbitMQ, or PostgreSQL nodes.

```mermaid
flowchart TB
    User["Customer / Admin Browser (HTTPS)"] --> R53["Route 53 DNS (shop.example.com)"]
    R53 --> PubALB["Public ALB (HTTPS :443 / ACM TLS)"]

    subgraph VPC["AWS VPC (10.0.0.0/16)"]
        subgraph PubSub["Public Subnets (AZ-a, AZ-b)"]
            PubALB
            NAT["NAT Gateways (AZ-a / AZ-b)"]
        end

        subgraph WebSub["Tier 1: Private Web Subnets (AZ-a, AZ-b)"]
            Web1["Web EC2 #1 (AZ-a)\nNginx :80 -> Next.js :3000"]
            Web2["Web EC2 #2 (AZ-b)\nNginx :80 -> Next.js :3000"]
        end

        subgraph AppSub["Tier 2: Private Application Subnets (AZ-a, AZ-b)"]
            IntALB["Internal ALB (HTTP/TLS :80)\nPath-based Microservice Router"]
            AuthSvc["Auth Service :8001"]
            UserSvc["User Service :8002"]
            ProdSvc["Product Service :8003"]
            CartSvc["Cart Service :8004"]
            OrderSvc["Order Service :8005"]
            InvSvc["Inventory Service :8006"]
            PaySvc["Payment Service :8007"]
            NotifSvc["Notification Service :8008"]
            Redis[("Redis 7 :6379\nCache-Aside")]
            RMQ[("RabbitMQ :5672\nAsync Events / DLQ")]
        end

        subgraph DBSub["Tier 3: Private Database Subnets (AZ-a, AZ-b, AZ-c)"]
            PgB["PgBouncer\n:6432 RW / :6433 RO"]
            HAProxy["HAProxy\n:5000 Primary / :5001 Replicas"]
            PG1[("PostgreSQL 16 + Patroni\nPrimary (AZ-a)")]
            PG2[("PostgreSQL 16 + Patroni\nReplica 1 (AZ-b)")]
            PG3[("PostgreSQL 16 + Patroni\nReplica 2 (AZ-c)")]
            ETCD[("etcd 3-Node Quorum\nAZ-a / AZ-b / AZ-c")]
        end

        subgraph ObsSub["Monitoring & Backup"]
            Prom["Prometheus + Alertmanager\n+ Grafana"]
        end
    end

    S3[("Amazon S3\npgBackRest WAL & Backups\n+ Product Assets")]
    SES["AWS SES / SMTP"]

    PubALB --> Web1 & Web2
    Web1 & Web2 -->|"Next.js BFF -> Internal ALB"| IntALB
    IntALB --> AuthSvc & UserSvc & ProdSvc & CartSvc & OrderSvc & InvSvc & PaySvc & NotifSvc

    ProdSvc --> Redis
    AuthSvc & OrderSvc & InvSvc & PaySvc & ProdSvc -->|"Publish Events"| RMQ
    RMQ -->|"Consume Events"| NotifSvc & UserSvc

    AuthSvc & UserSvc & ProdSvc & CartSvc & OrderSvc & InvSvc & PaySvc & NotifSvc --> PgB
    PgB --> HAProxy
    HAProxy --> PG1 & PG2 & PG3
    PG1 -.->|"Streaming Replication"| PG2 & PG3
    PG1 & PG2 & PG3 <--> ETCD
    PG1 -->|"pgBackRest WAL + Backups"| S3
    NotifSvc --> SES
    Prom -.->|"Scrape Exporters & /metrics"| Web1 & Web2 & AuthSvc & ProdSvc & OrderSvc & PG1 & PG2 & PG3 & Redis & RMQ
```

---

## 2. Tier 1: Frontend BFF & Cookie Security Design

To prevent backend secret exposure and XSS-based JWT theft, the Next.js App Router application operates as a **Backend-for-Frontend (BFF)** behind Nginx on the Web EC2 tier:

1. **Nginx (`:80`)** on each Web EC2 receives traffic from the Public ALB, enforces security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`), limits body sizes (`client_max_body_size 10m`), rate-limits auth endpoints, exposes `/healthz` for the Public ALB health check, and proxies requests to `127.0.0.1:3000` (Next.js).
2. **Next.js Server Components & Route Handlers (`/api/bff/...`)** communicate exclusively with `INTERNAL_API_BASE_URL` (the Internal ALB DNS name — a server-only environment variable, never `NEXT_PUBLIC_*`).
3. **Authentication Cookies**:
   - On login/register, the Next.js Route Handler calls `auth-service`, receives `access_token` (15m) and `refresh_token` (7d), and stores them in `HttpOnly`, `Secure`, `SameSite=Lax` cookies.
   - Browser JavaScript never reads raw JWTs.
   - When an API call returns `401 Unauthorized`, the BFF proxy transparently calls `POST /api/auth/refresh`, rotates cookies, and retries the request once.
   - Mutating BFF routes validate `Origin`/`Host` headers + custom `X-Requested-With: XMLHttpRequest` header to block CSRF.

---

## 3. Microservice Boundaries & Dependency DAG

Every microservice is an **independent FastAPI application** with its own directory under `backend/<service-name>/`, own `requirements.txt`, own `alembic/` migrations, own `.env` file, own OS user, and own `systemd` service unit.

### Strictly Acyclic Dependency Graph

```mermaid
flowchart LR
    Order["order-service :8005\n(Checkout Saga Orchestrator)"]
    Cart["cart-service :8004"]
    Product["product-service :8003"]
    Inventory["inventory-service :8006"]
    User["user-service :8002"]
    Payment["payment-service :8007"]
    Auth["auth-service :8001"]
    Notif["notification-service :8008"]
    RMQ[("RabbitMQ\necommerce.events")]

    Order -->|"HTTP: get & clear cart"| Cart
    Order -->|"HTTP: validate address"| User
    Order -->|"HTTP: verify prices"| Product
    Order -->|"HTTP: reserve / release stock"| Inventory
    Order -->|"HTTP: initiate / refund"| Payment

    Cart -->|"HTTP: price & product lookup"| Product
    Cart -->|"HTTP: availability check"| Inventory

    Auth -.->|"AMQP: auth.user.registered\nauth.password.reset_requested"| RMQ
    Order -.->|"AMQP: order.created\norder.confirmed\norder.cancelled"| RMQ
    Payment -.->|"AMQP: payment.confirmed\npayment.failed\npayment.refunded"| RMQ
    Inventory -.->|"AMQP: inventory.low_stock"| RMQ

    RMQ -.->|"AMQP consume"| Notif
    RMQ -.->|"AMQP consume (auto-profile)"| User
```

### Boundary Rules
1. **No Circular Dependencies:** Notice the synchronous call graph is a strict Directed Acyclic Graph (DAG). Leaf services (`auth`, `user`, `product`, `inventory`, `payment`, `notification`) make zero synchronous HTTP calls to other microservices.
2. **Decentralized JWT Verification (RS256):** `auth-service` holds the RSA private key and signs JWTs. All other 7 microservices verify JWT signatures locally using the RSA public key (`/etc/ecommerce/keys/jwt_public.pem`), eliminating synchronous runtime coupling to `auth-service` on every API request.
3. **Zero Cross-Service DB Access:** Each service connects exclusively to its own PostgreSQL database using its own least-privilege role.
4. **Shared Library Boundary (`shared/`):** Contains **only** cross-cutting technical utilities (`common` HTTP resilience/circuit-breaker/correlation-ID/schemas, `security` RS256 JWT verification & RBAC dependencies, `logging` structured JSON logging with secret redaction, `observability` Prometheus metrics & health checks). **Zero domain or business logic** is placed in `shared/`. Each service installs `shared` as an editable/versioned package into its own Python virtual environment.

---

## 4. Checkout Saga, Transactional Outbox & Idempotency Flow

Distributed two-phase commits (2PC) across microservices are explicitly avoided. Checkout uses an **Orchestration-based Saga** owned by `order-service`, paired with:
- **Client Idempotency Key (`Idempotency-Key` header):** Stored uniquely in `order_db.idempotency_keys` (and `payment_db.payments.idempotency_key`) so network retries return the original order/payment response without double-charging or double-reserving stock.
- **Pessimistic Row Locking (`SELECT ... FOR UPDATE`)** in `inventory-service` to prevent overselling under concurrent checkouts.
- **Compensating Transactions:** If payment fails or times out, `order-service` automatically calls `POST /inventory/release` to release reserved stock and transitions the order to `FAILED`/`CANCELLED`.
- **Transactional Outbox Pattern:** `order-service` writes the order row and an `outbox_events` row in the **same local PostgreSQL transaction**. A background outbox relay worker inside `order-service` polls unpublished rows (`FOR UPDATE SKIP LOCKED`), publishes them to RabbitMQ with publisher confirms, and marks them `published_at`.

```mermaid
sequenceDiagram
    autonumber
    actor Customer
    participant Order as Order Service :8005
    participant Cart as Cart Service :8004
    participant User as User Service :8002
    participant Prod as Product Service :8003
    participant Inv as Inventory Service :8006
    participant Pay as Payment Service :8007
    participant RMQ as RabbitMQ
    participant Notif as Notification Service :8008

    Customer->>Order: POST /api/orders (Idempotency-Key: K1)
    Order->>Order: Check idempotency_keys(K1) in order_db
    Order->>User: GET /api/users/addresses (verify shipping address)
    Order->>Cart: GET /api/cart (fetch user cart items)
    Order->>Prod: GET /api/products/{id} (authoritative prices)
    Order->>Order: Create Order (status=PENDING_INVENTORY)

    Order->>Inv: POST /api/inventory/reserve (order_id, items)
    Inv->>Inv: BEGIN; SELECT ... FOR UPDATE; check available >= qty; INSERT reservation; COMMIT
    alt Insufficient Stock
        Inv-->>Order: 409 Conflict (INSUFFICIENT_STOCK)
        Order->>Order: Mark Order FAILED
        Order-->>Customer: 409 Conflict
    else Stock Reserved
        Inv-->>Order: 200 OK (reservation_id)
        Order->>Order: Update Order (status=PENDING_PAYMENT)
        Order->>Pay: POST /api/payments/initiate (order_id, amount, Idempotency-Key: K1)
        Pay-->>Order: 201 Created (payment_id, status=PENDING)
        Order->>Pay: POST /api/payments/{payment_id}/confirm (mock_outcome)
        alt Payment Confirmed
            Pay-->>Order: 200 OK (status=CONFIRMED)
            Order->>Order: TX: Update Order=CONFIRMED + INSERT outbox_events(order.confirmed)
            Order->>Cart: DELETE /api/cart (best-effort cart clear)
            Order-->>Customer: 201 Created (Order Confirmed)
            Order--)RMQ: Outbox Relay publishes order.confirmed (publisher confirm)
            RMQ--)Notif: Deliver order.confirmed (idempotent consumer)
            Notif->>Notif: Render template & send email via SMTP/SES
        else Payment Failed / Timeout
            Pay-->>Order: 402 Payment Required / 504 Timeout
            Order->>Inv: POST /api/inventory/release (COMPENSATION)
            Inv-->>Order: 200 OK (stock released)
            Order->>Order: TX: Update Order=PAYMENT_FAILED + INSERT outbox_events(order.failed)
            Order-->>Customer: 402 Payment Failed
        end
    end
```

---

## 5. Resilience Controls (Timeouts, Retries, Circuit Breakers)

All inter-service HTTP calls use `shared.common.http_client.ResilientHttpClient` built on `httpx.AsyncClient`:

| Control | Configuration | Behavior |
| :--- | :--- | :--- |
| **Connect / Read Timeouts** | `connect=2.0s`, `read=5.0s`, `pool=2.0s` | Prevents thread/coroutine starvation when a downstream service hangs |
| **Bounded Retries** | Max 2 retries with exponential backoff + jitter (`0.2s`, `0.5s`) | Only applied to **idempotent** operations (`GET`, or `POST` carrying `Idempotency-Key`) on `502/503/504` or transport errors |
| **Circuit Breaker** | Opens after `5` consecutive failures in `30s`; half-open probe after `20s` | Fails fast with `503 Service Unavailable` instead of cascading latency across the fleet |
| **Correlation IDs** | `X-Correlation-ID` generated at edge / propagated on every HTTP hop & RabbitMQ header | Enables end-to-end distributed request tracing across logs without requiring a heavy APM |
| **Graceful Redis Degradation** | `socket_timeout=1.5s`, catch `RedisError` | On Redis outage, `product-service` falls back directly to PostgreSQL replica reads and increments `redis_fallback_total` metric |
| **Graceful RabbitMQ Degradation** | Transactional Outbox in PostgreSQL | If RabbitMQ is temporarily down, checkout still succeeds and outbox rows stay queued in PostgreSQL until RabbitMQ recovers |
