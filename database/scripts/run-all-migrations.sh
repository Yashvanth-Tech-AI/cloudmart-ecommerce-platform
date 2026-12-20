#!/usr/bin/env bash
# =============================================================================
# Run Per-Service Alembic Migrations Against PostgreSQL Primary
# =============================================================================
# Requires <SVC>_MIGRATOR_PASS env vars and DB_PRIMARY_DIRECT_HOST (HAProxy :5000).
# Never runs migrations through PgBouncer transaction pool or with superuser.
# =============================================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_HOST="${DB_PRIMARY_DIRECT_HOST:-pgbouncer.internal.local}"
DB_PORT="${DB_PRIMARY_DIRECT_PORT:-5000}"
DB_SSL_MODE="${DB_SSL_MODE:-require}"
ACTION="${1:-upgrade}"
REVISION="${2:-head}"

declare -A SERVICE_DIRS=(
    [auth]="auth-service"
    [user]="user-service"
    [product]="product-service"
    [cart]="cart-service"
    [order]="order-service"
    [inventory]="inventory-service"
    [payment]="payment-service"
    [notification]="notification-service"
)

for svc in auth user product cart order inventory payment notification; do
    upper="${svc^^}"
    pass_var="${upper}_MIGRATOR_PASS"
    if [[ -z "${!pass_var:-}" ]]; then
        echo "ERROR: ${pass_var} is not set." >&2
        exit 1
    fi

    svc_dir="${REPO_ROOT}/backend/${SERVICE_DIRS[$svc]}"
    venv_alembic="${svc_dir}/.venv/bin/alembic"
    if [[ ! -x "${venv_alembic}" ]]; then
        venv_alembic="alembic"
    fi

    echo "=== Running alembic ${ACTION} ${REVISION} for ${SERVICE_DIRS[$svc]} (${svc}_db) ==="
    (
        cd "${svc_dir}"
        DATABASE_MIGRATION_URL="postgresql+psycopg://${svc}_migrator:${!pass_var}@${DB_HOST}:${DB_PORT}/${svc}_db?sslmode=${DB_SSL_MODE}" \
            "${venv_alembic}" "${ACTION}" "${REVISION}"
    )
done

echo "All 8 microservice migrations completed successfully."
