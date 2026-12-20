# 01. Testing, Failure-Testing Playbook & Troubleshooting Guide

## 1. Automated Test Execution

### Backend Microservices Suite (Unit, Integration & 8-Service End-to-End Saga)
```bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r tests/requirements-test.txt
pytest -v
```
Covered scenarios:
- `tests/unit/test_auth_and_users.py`: Registration, duplicate rejection, RS256 verification, refresh rotation + token reuse family revocation, brute-force account lockout, password reset, lazy profile creation, cross-user 403 isolation, single-default address enforcement, idempotent RabbitMQ registration consumer.
- `tests/unit/test_products_and_cache.py`: Admin-only catalog RBAC, Redis cache-aside populate & O(1) invalidation on admin update, static route precedence (`/featured`, `/search`, `/categories`), graceful PostgreSQL fallback during simulated Redis outage.
- `tests/unit/test_inventory_and_payments.py`: Oversell prevention (`409 INSUFFICIENT_STOCK`), idempotent reserve/release per `order_id`, low-stock alerting endpoint, PCI-safe schema rejection of raw card numbers/CVVs (`422`), idempotent payment initiation, confirmation & full refund state transitions.
- `tests/e2e/test_checkout_saga_e2e.py`: Full live ASGI chain across **all 8 microservices** covering Register -> Admin Catalog/Inventory -> Address -> Cart -> Idempotent Checkout Saga -> Outbox event -> Notification delivery & deduplication -> Payment decline automatic inventory compensation -> Order cancellation inventory release & refund.

### Frontend Validation
```bash
cd frontend
npm ci
npm run typecheck
npm run build
```

---

## 2. Non-Destructive Failure Testing Playbook (Staging / Demo Environment ONLY)

> **Safety Rule:** NEVER execute destructive chaos or failover drills against live production customer data.

| # | Failure Scenario | Controlled Test Action | Expected Resilient Behavior |
| :-: | :--- | :--- | :--- |
| 1 | **Web EC2 Failure** | `sudo systemctl stop nginx` on `web-1` | Public ALB marks `web-1` unhealthy within ~45s (`/healthz`); 100% traffic shifts to `web-2` with zero downtime; ASG replaces unhealthy instance. |
| 2 | **App Microservice Down** | `sudo systemctl stop ecommerce-cart` | Internal ALB ejects stopped target; upstream calls fail fast via `ResilientHttpClient` circuit breaker (`503`) without cascading hangs. |
| 3 | **Redis Outage** | `sudo systemctl stop redis-server` | `product-service` logs warning, increments `ecommerce_cache_errors_total`, and serves catalog seamlessly from PostgreSQL Read Replicas; Prometheus fires `RedisDown`. |
| 4 | **RabbitMQ Outage** | `sudo systemctl stop rabbitmq-server` | Checkout STILL succeeds! `order-service` persists `order.confirmed` in `order_db.outbox_events`. When RabbitMQ restarts, outbox relay drains queued events and `notification-service` sends confirmation emails without duplicates. |
| 5 | **PostgreSQL Primary Failure** | `patronictl switchover` (controlled) or stop `patroni` on `pg-1` | etcd lease expires -> Patroni promotes `pg-2` (sync standby) within ~20–30s (RPO=0) -> HAProxy `:5000` detects new `/primary` -> microservices reconnect cleanly via PgBouncer `:6432`. When `pg-1` restarts, `pg_rewind` rejoins it as standby. |
| 6 | **PostgreSQL Replica Failure** | Stop `patroni` on `pg-3` | HAProxy `:5001` removes `pg-3` within 9s; reads continue on `pg-2` (and fall back to primary if all replicas stop). |
| 7 | **Backup Restore Drill** | Run `pgBackRest restore` on isolated staging EC2 | Verifies S3 IAM permissions, AES-256 cipher passphrase, and WAL replay integrity end to end. |

---

## 3. Troubleshooting Cookbook

- **PgBouncer `prepared statement "..." already exists` error:** Verify service uses `psycopg` v3 with `prepare_threshold=None` (configured automatically in `shared/common/database.py`).
- **Next.js login succeeds but `/profile` redirects to `/login`:** If testing over plain HTTP locally without HTTPS, set `COOKIE_SECURE=false` in `frontend/.env.local`. In AWS behind Public ALB HTTPS, keep `COOKIE_SECURE=true`.
- **Internal ALB target shows Unhealthy:** Run `curl -i http://127.0.0.1:<port>/health/ready` on the App EC2 and inspect `/var/log/ecommerce/<service>.err.log` (usually DB credentials or Security Group rule to PgBouncer `:6432`).
- **Patroni refuses to promote replica:** Check etcd quorum (`etcdctl endpoint health`) and replication lag (`patronictl list`); ensure `maximum_lag_on_failover` is not exceeded.
- **RabbitMQ messages piling up in `*.dlq`:** Inspect `notification-service` logs (`journalctl -u ecommerce-notification -n 100`) for SMTP/SES credential or sandbox email verification errors.
