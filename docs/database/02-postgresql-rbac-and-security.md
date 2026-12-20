# 02. PostgreSQL 16 RBAC, Authentication & Security Hardening

## 1. Zero-Shared-Superuser Role Architecture

No application microservice ever connects as `postgres` or any role with `SUPERUSER`, `CREATEDB`, `CREATEROLE`, or `BYPASSRLS`. Each of the 8 microservices receives three distinct `NOINHERIT` roles scoped strictly to its own database:

| Role Pattern | Privileges | Session Guardrails | Used By |
| :--- | :--- | :--- | :--- |
| `<svc>_migrator` | Database owner, `USAGE, CREATE ON SCHEMA public`, DDL (`CREATE/ALTER/DROP`) | Direct Primary only (`HAProxy :5000`) | Alembic migrations during deployments |
| `<svc>_rw` | `CONNECT`, `USAGE ON SCHEMA public`, `SELECT/INSERT/UPDATE/DELETE` on tables, `USAGE/SELECT` on sequences | `CONNECTION LIMIT 50`, `statement_timeout='15s'`, `idle_in_transaction_session_timeout='30s'` | FastAPI runtime writes & strongly-consistent reads via PgBouncer `:6432` |
| `<svc>_ro` | `CONNECT`, `USAGE ON SCHEMA public`, `SELECT` only | `default_transaction_read_only='on'`, `statement_timeout='15s'` | FastAPI eligible read-replica queries via PgBouncer `:6433` |

### Automatic Privilege Inheritance via `ALTER DEFAULT PRIVILEGES`
Because Alembic runs as `<svc>_migrator`, every newly created table or sequence would normally be unreadable by `<svc>_rw` and `<svc>_ro`. Our bootstrap script ([02_grant_service_privileges.sql](file:///d:/MY%20PROJECTS/3-tier-application/database/roles/02_grant_service_privileges.sql)) executes:

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE product_migrator IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO product_rw;
ALTER DEFAULT PRIVILEGES FOR ROLE product_migrator IN SCHEMA public
    GRANT SELECT ON TABLES TO product_ro;
```

This ensures zero manual `GRANT` drift after future Alembic schema migrations while keeping `product_rw` incapable of `DROP TABLE` or `ALTER TABLE`.

---

## 2. Network & TLS Hardening (`pg_hba.conf` & `postgresql.conf`)

1. **SCRAM-SHA-256 Only:** `password_encryption = 'scram-sha-256'`. Legacy `md5` and `trust` authentication over TCP are prohibited.
2. **Mandatory TLS (`hostssl`):** All non-local TCP connections in `pg_hba.conf` use `hostssl` with `ssl_min_protocol_version = 'TLSv1.3'` (or `TLSv1.2`), rejecting plaintext connections (`hostnossl all all 0.0.0.0/0 reject`).
3. **Strict Subnet Restrictions:**
   - Only the DB Router subnet (`sg-db-router`, PgBouncer/HAProxy) can connect to application databases on `:5432`.
   - Only peer PostgreSQL nodes (`sg-postgres`) can connect as `replicator` to `replication`.
   - Only the Monitoring EC2 (`sg-monitoring`) can connect as `metrics_exporter`.
4. **Superuser Blocked at Pooler:** `pgbouncer.get_auth()` explicitly filters `rolsuper = FALSE AND rolname <> 'replicator'`, guaranteeing superuser credentials cannot pass through PgBouncer even if leaked.

---

## 3. Audit Logging (`pgaudit` + PostgreSQL Native Logs)

Configured in Patroni `postgresql.parameters` (implemented in Phase 5):
- `shared_preload_libraries = 'pg_stat_statements,pgaudit'`
- `pgaudit.log = 'ddl,role,misc_set'` — logs all schema modifications, `GRANT`/`REVOKE`/`ALTER ROLE` changes, and privilege escalations.
- `log_connections = on` and `log_disconnections = on` — captures failed and successful login attempts (scraped/alerted for brute-force DB probing).
- `log_min_duration_statement = 1000` — logs slow queries exceeding 1 second without logging routine parameters containing PII.

---

## 4. Password Rotation Workflow

1. Run [rotate-role-password.sh](file:///d:/MY%20PROJECTS/3-tier-application/database/scripts/rotate-role-password.sh) on the PostgreSQL Primary:
   ```bash
   sudo -u postgres ./database/scripts/rotate-role-password.sh product_rw
   ```
2. Update the secret in AWS Secrets Manager / `/etc/ecommerce/product-service.env`.
3. Restart `ecommerce-product.service` cleanly (`systemctl restart ecommerce-product.service`).
4. **Zero-Downtime Enterprise Upgrade:** In full production with zero-drop rotation, alternate between paired roles (`product_rw_a` / `product_rw_b`) so the retiring role remains valid during rolling ASG restarts before revoking it.

---

## 5. Automated Verification

After running [bootstrap-databases.sh](file:///d:/MY%20PROJECTS/3-tier-application/database/scripts/bootstrap-databases.sh), execute [verify-rbac.sh](file:///d:/MY%20PROJECTS/3-tier-application/database/scripts/verify-rbac.sh) on the primary to verify:
- Cross-database isolation (`product_rw` rejected from `auth_db`)
- Read-only enforcement (`product_ro` rejected from `INSERT`)
- DDL restriction (`product_rw` rejected from `CREATE TABLE`)
- PgBouncer superuser denial (`pgbouncer.get_auth('postgres')` returns 0 rows)
