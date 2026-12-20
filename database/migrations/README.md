# Database Migrations Strategy

Each microservice **owns its own Alembic migration history** under `backend/<service-name>/alembic/`.

## Rules

1. **Dedicated Migrator Role:** Always execute Alembic migrations using `<svc>_migrator` against the **PostgreSQL Primary** (`HAProxy :5000` or direct primary during maintenance)—never use `<svc>_rw` or `postgres` superuser.
2. **No Shared `alembic_version` Table:** Because every service has its own isolated database (`auth_db`, `user_db`, etc.), each service maintains its own independent `alembic_version` table and release cadence.
3. **Reference DDL vs. Alembic:**
   - `database/schemas/01_auth_db.sql` .. `08_notification_db.sql` provide the baseline PostgreSQL 16 DDL for initial cluster bootstrap and DBA review.
   - `backend/<service>/alembic/` manages incremental forward/rollback migrations across deployments.
   - When bootstrapping a brand-new database from `database/schemas/*.sql`, run `alembic stamp head` for each service so Alembic tracks the baseline cleanly, OR skip `database/schemas/*.sql` and run `alembic upgrade head` directly.

## Example Migration Command (Single Service)

```bash
export DATABASE_MIGRATION_URL="postgresql+psycopg://product_migrator:${PRODUCT_MIGRATOR_PASS}@db-router.internal.local:5000/product_db?sslmode=require"
cd /opt/ecommerce/product-service
.venv/bin/alembic upgrade head
```

## Running All Migrations

See `database/scripts/run-all-migrations.sh` for automated sequential execution across all 8 services.
