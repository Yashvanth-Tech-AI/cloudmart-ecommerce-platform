# 01. Database Ownership, PostgreSQL 16 HA, Caching & Messaging Design

## 1. Logical Database Isolation & Ownership

Each of the 8 microservices owns a **dedicated logical database** inside the Patroni-managed PostgreSQL 16 cluster. Every database has `REVOKE ALL ON DATABASE <db> FROM PUBLIC;` and strictly isolated least-privilege roles. No application ever connects as `postgres` (superuser).

| Microservice | Database | Migrator Role (DDL) | App RW Role (DML) | App RO Role (Replicas) | Owned Tables |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `auth-service` | `auth_db` | `auth_migrator` | `auth_rw` | `auth_ro` | `users_auth`, `refresh_tokens`, `password_reset_tokens`, `login_audit_logs` |
| `user-service` | `user_db` | `user_migrator` | `user_rw` | `user_ro` | `user_profiles`, `addresses`, `processed_events` |
| `product-service` | `product_db` | `product_migrator` | `product_rw` | `product_ro` | `categories`, `products`, `product_images` |
| `cart-service` | `cart_db` | `cart_migrator` | `cart_rw` | *(Primary only)* | `carts`, `cart_items` |
| `order-service` | `order_db` | `order_migrator` | `order_rw` | `order_ro` | `orders`, `order_items`, `order_status_history`, `idempotency_keys`, `outbox_events` |
| `inventory-service` | `inventory_db` | `inventory_migrator` | `inventory_rw` | *(Primary only)* | `inventory_items`, `inventory_reservations`, `inventory_audit_log` |
| `payment-service` | `payment_db` | `payment_migrator` | `payment_rw` | *(Primary only)* | `payments`, `payment_events`, `outbox_events` |
| `notification-service` | `notification_db` | `notification_migrator` | `notification_rw` | *(Primary only)* | `notifications`, `processed_events` |

### Infrastructure Roles (Non-Application)
- `replicator` (`REPLICATION`, `LOGIN`): Used strictly by Patroni/PostgreSQL streaming replication and `pg_rewind`.
- `patroni_admin` / `postgres`: Used strictly by Patroni local lifecycle management (never configured in microservice `.env` files).
- `pgbouncer_auth` (`LOGIN`, `SECURITY DEFINER` lookup function): Used by PgBouncer `auth_query` to verify SCRAM-SHA-256 credentials cleanly without storing plaintext passwords in `userlist.txt`.
- `metrics_exporter` (`pg_monitor` role): Used strictly by Prometheus `postgres_exporter`.

---

## 2. Read/Write Database Routing Policy (Strong vs. Eventual Consistency)

**Rule:** Never blindly route all `SELECT` queries to read replicas. Asynchronous or slightly lagging replicas can cause stale reads, overselling, or missing newly-created records.

| Endpoint / Operation | Target Endpoint | Consistency Requirement & Rationale |
| :--- | :--- | :--- |
| `GET /products`, `/products/{id}`, `/products/categories`, `/products/search`, `/products/featured` | **Replica (`:6433 -> HAProxy :5001`)** (after Redis miss) | Eventual consistency (few ms lag) is completely acceptable for storefront browsing |
| `GET /orders` (historical order list) | **Replica (`:6433`)** | Read-heavy order history listing |
| `GET /orders/{order_id}`, `POST /orders`, `POST /orders/{id}/cancel` | **Primary (`:6432 -> HAProxy :5000`)** | Read-after-write consistency & Checkout Saga state transitions |
| `GET /inventory/{id}`, `POST /inventory/reserve`, `POST /inventory/release`, `PUT /inventory/{id}` | **Primary (`:6432`)** | Strong consistency & `SELECT ... FOR UPDATE` to prevent overselling |
| All `payment-service` reads & writes | **Primary (`:6432`)** | Financial state integrity & idempotency enforcement |
| All `cart-service` reads & writes | **Primary (`:6432`)** | Immediate read-after-write when adding/updating cart items |
| All `auth-service` login, refresh, logout, password reset | **Primary (`:6432`)** | Token revocation & brute-force counters must be strictly consistent |
| `user-service` profile/address mutations + immediate reads | **Primary (`:6432`)** (`GET /users/{id}` admin lookups may use Replica) | Immediate read-after-write on address edits before checkout |

---

## 3. PostgreSQL 16 HA Architecture (Patroni + etcd + HAProxy + PgBouncer)

```mermaid
flowchart LR
    Apps["FastAPI Microservices\n(8 Services)"] --> PgBRW["PgBouncer :6432\n(Transaction Pool - RW)"]
    Apps --> PgBRO["PgBouncer :6433\n(Transaction Pool - RO)"]

    PgBRW --> HAPRW["HAProxy :5000\nCheck: HTTP GET :8008/primary"]
    PgBRO --> HAPRO["HAProxy :5001\nCheck: HTTP GET :8008/replica?lag=10MB"]

    HAPRW --> PG1[("PG16 Primary\nPatroni :8008 (AZ-a)")]
    HAPRO --> PG2[("PG16 Replica 1\nPatroni :8008 (AZ-b)")]
    HAPRO --> PG3[("PG16 Replica 2\nPatroni :8008 (AZ-c)")]

    PG1 -->|"Streaming WAL"| PG2 & PG3
    PG1 & PG2 & PG3 <-->|"Leader Lock / TTL 30s"| ETCD["etcd 3-Node Quorum\nAZ-a / AZ-b / AZ-c"]
    PG1 -->|"pgBackRest Archive"| S3[("Amazon S3 Encrypted Repo")]
```

### etcd Quorum Placement & Two-AZ Limitation Honesty
- **3-AZ Placement (Recommended):** `etcd-1` (AZ-a), `etcd-2` (AZ-b), `etcd-3` (AZ-c). Majority quorum = 2 of 3. The cluster survives the complete loss of **any single AZ** without losing quorum or triggering split-brain.
- **2-AZ Placement Limitation (Documented Explicitly):** Two etcd members (`N=2`, quorum=2) provide **worse** availability than one node because losing either node breaks quorum. Therefore, if an AWS region or budget restricts you to **2 AZs**, you MUST still deploy **3 etcd members** (e.g., 2 in AZ-a, 1 in AZ-b) and accept the documented asymmetric failure limitation:
  - Losing AZ-b (1 member) -> 2/3 remain -> **Cluster survives & fails over cleanly.**
  - Losing AZ-a (2 members) -> 1/3 remains -> **Quorum is lost; PostgreSQL demotes primary to read-only (safe against split-brain, manual intervention required to restore writes).**

### Replication, Failover, Split-Brain & `pg_rewind`
1. **Synchronous vs. Asynchronous Replication:**
   - Configured in Patroni with `synchronous_mode: true`, `synchronous_mode_strict: false`, `synchronous_node_count: 1`.
   - At least one replica synchronously acknowledges WAL writes (zero committed data loss on primary failure!). If both replicas fail simultaneously, `synchronous_mode_strict: false` prevents the primary from hanging writes indefinitely while firing an immediate critical Prometheus alert (`PostgresSyncReplicaDown`).
2. **Split-Brain Prevention & Fencing:**
   - Patroni uses a distributed leader key in etcd (`ttl: 30s`, `loop_wait: 10s`, `retry_timeout: 10s`).
   - If the primary loses connectivity to etcd and cannot renew its lease before TTL expiry, Patroni immediately demotes PostgreSQL to read-only (`pg_ctl stop` / restart as standby) *before* another node acquires the leader key.
   - Linux software watchdog (`/dev/watchdog` / `softdog`) can be enabled so an unresponsive kernel is hard-reset if Patroni hangs.
3. **Controlled Old-Primary Rejoin (`pg_rewind`):**
   - `wal_log_hints: on` and `data_checksums: true` (at `initdb`) are enabled so when a failed primary comes back online, Patroni automatically executes `pg_rewind` to align divergent WAL blocks and rejoin it cleanly as a replica without a full base backup.
4. **HAProxy Lag-Aware Replica Routing:**
   - `:5000` checks `GET http://<pg>:8008/primary` -> routes exclusively to the current leader.
   - `:5001` checks `GET http://<pg>:8008/replica?lag=10MB` -> automatically pulls any replica out of the read rotation if replication lag exceeds 10 MB, and falls back to the primary (via HAProxy `backup` directive) only if all replicas are unavailable.

### PgBouncer Transaction Pooling Caveats (Documented & Handled in Code)
Because PgBouncer runs in `pool_mode = transaction`:
1. **Prepared Statements:** Disabled in every microservice (`psycopg` v3 `prepare_threshold=None`) because a server connection may switch between clients after each transaction.
2. **Session-Level State:** Application code never relies on session-scoped `SET`, `LISTEN/NOTIFY`, or `CREATE TEMP TABLE` across transaction boundaries.
3. **Long-Running Transactions:** `statement_timeout = 15s` and `idle_in_transaction_session_timeout = 30s` are configured in PostgreSQL so stuck clients cannot exhaust the PgBouncer pool.
4. **Alembic Migrations:** Executed using the dedicated `<svc>_migrator` role directly against the Primary endpoint (session-mode or direct HAProxy `:5000`), never through transaction-pooled app roles.

---

## 4. Redis Caching Strategy

- **Pattern:** Cache-Aside implemented in `product-service`.
- **Key Naming Convention:**
  - `ecom:v1:product:{product_id}` (TTL: `300s` + random 0–30s jitter to prevent cache stampede)
  - `ecom:v1:products:list:{sha256_of_normalized_query}` (TTL: `120s`)
  - `ecom:v1:products:featured` (TTL: `300s`)
  - `ecom:v1:categories:all` (TTL: `900s`)
  - `ecom:v1:ratelimit:login:{ip_or_email}` (TTL: `900s` — non-sensitive counter only, never passwords/tokens)
- **Cache Invalidation:** On admin `POST`/`PUT`/`DELETE` in `product-service`, explicitly delete `ecom:v1:product:{id}`, `ecom:v1:products:featured`, `ecom:v1:categories:all`, and bump a lightweight namespace version key (`ecom:v1:products:list:ver`) for instant O(1) list invalidation (avoiding dangerous `KEYS *` scans in production!).
- **Graceful Degradation:** All Redis calls enforce `socket_timeout=1.5s`; exceptions are caught, logged, metered (`redis_errors_total`), and served cleanly from PostgreSQL.
- **Queries That MUST Bypass Redis Caching:**
  - Inventory stock counts & reservations (`inventory-service`)
  - Shopping cart totals & items (`cart-service`)
  - Order creation, status, and checkout validation (`order-service`)
  - Payment initiation, confirmation, and refunds (`payment-service`)
  - Sensitive auth credentials, JWT secrets, refresh tokens, password reset tokens (`auth-service`)

---

## 5. RabbitMQ Asynchronous Event Architecture

- **Virtual Host:** `/ecommerce`
- **Main Exchange:** `ecommerce.events` (`type=topic`, `durable=true`)
- **Dead-Letter Exchange:** `ecommerce.dlx` (`type=direct`, `durable=true`)
- **Retry Exchange:** `ecommerce.retry` (`type=direct`, `durable=true`) using per-queue TTL (`x-message-ttl: 30000`) routing back to main queues, capped at 3 attempts via `x-death` header inspection before dead-lettering to `*.dlq`.

| Routing Key | Publisher | Consumer Queue(s) | Dead-Letter Queue | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `auth.user.registered` | `auth-service` | `user.registration.q`, `notification.events.q` | `user.registration.dlq`, `notification.events.dlq` | Auto-provision customer profile & send welcome email |
| `auth.password.reset_requested` | `auth-service` | `notification.events.q` | `notification.events.dlq` | Send password reset email |
| `order.created` / `order.confirmed` / `order.cancelled` / `order.shipped` | `order-service` (Outbox) | `notification.events.q` | `notification.events.dlq` | Send order confirmation, cancellation, or shipping emails |
| `payment.confirmed` / `payment.failed` / `payment.refunded` | `payment-service` (Outbox) | `notification.events.q` | `notification.events.dlq` | Send payment receipt / failure / refund emails |
| `inventory.low_stock` | `inventory-service` | `notification.events.q` | `notification.events.dlq` | Send ops/admin low-stock alert |

**Reliability Guarantees:**
- **Durable queues & persistent messages** (`delivery_mode=PERSISTENT`).
- **Publisher Confirms** enabled on every producer channel.
- **Manual Consumer Acknowledgements (`basic_ack` / `basic_nack`)** only after DB commit.
- **Idempotent Consumers:** Every event carries a unique `event_id` (UUID). Consumers record `event_id` in `processed_events (event_id PRIMARY KEY)` inside the same local DB transaction; duplicate redeliveries are acknowledged and safely skipped.
