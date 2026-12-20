#!/usr/bin/env bash
# =============================================================================
# Bootstrap PostgreSQL 16 Databases, Least-Privilege Roles & Baseline Schemas
# =============================================================================
# Run on the PostgreSQL 16 PRIMARY node as the `postgres` OS user (or with
# PGHOST/PGPORT/PGUSER pointing directly to the Patroni Primary).
#
# Usage:
#   chmod 600 /etc/ecommerce/db-bootstrap.env   # contains *_PASS variables
#   source /etc/ecommerce/db-bootstrap.env
#   ./database/scripts/bootstrap-databases.sh
#
# If password env vars are unset, this script generates cryptographically strong
# 32-character random passwords and writes them ONLY to a root/postgres 0600
# output file (/var/lib/postgresql/generated-db-credentials.env) for transfer
# to AWS Secrets Manager / /etc/ecommerce/*.env.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-postgres}"
CREDS_OUT="${CREDS_OUT:-/tmp/ecommerce-generated-db-creds.env}"
APPLY_SCHEMAS="${APPLY_SCHEMAS:-true}"
APPLY_SEEDS="${APPLY_SEEDS:-false}"

SERVICES=(auth user product cart order inventory payment notification)

gen_pass() {
    openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32
}

ensure_var() {
    local var_name="$1"
    if [[ -z "${!var_name:-}" ]]; then
        local generated
        generated="$(gen_pass)"
        export "${var_name}=${generated}"
        echo "${var_name}=${generated}" >> "${CREDS_OUT}"
    fi
}

umask 077
touch "${CREDS_OUT}"
chmod 600 "${CREDS_OUT}"

echo "[1/5] Checking required role passwords..."
ensure_var REPLICATOR_PASS
ensure_var PG_EXPORTER_PASS
ensure_var PGBOUNCER_AUTH_PASS

for svc in "${SERVICES[@]}"; do
    upper="${svc^^}"
    ensure_var "${upper}_MIGRATOR_PASS"
    ensure_var "${upper}_RW_PASS"
    ensure_var "${upper}_RO_PASS"
done

echo "[2/5] Creating least-privilege roles and 8 isolated databases..."
psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d postgres \
    -v replicator_pass="${REPLICATOR_PASS}" \
    -v pg_exporter_pass="${PG_EXPORTER_PASS}" \
    -v pgbouncer_auth_pass="${PGBOUNCER_AUTH_PASS}" \
    -v auth_migrator_pass="${AUTH_MIGRATOR_PASS}" \
    -v auth_rw_pass="${AUTH_RW_PASS}" \
    -v auth_ro_pass="${AUTH_RO_PASS}" \
    -v user_migrator_pass="${USER_MIGRATOR_PASS}" \
    -v user_rw_pass="${USER_RW_PASS}" \
    -v user_ro_pass="${USER_RO_PASS}" \
    -v product_migrator_pass="${PRODUCT_MIGRATOR_PASS}" \
    -v product_rw_pass="${PRODUCT_RW_PASS}" \
    -v product_ro_pass="${PRODUCT_RO_PASS}" \
    -v cart_migrator_pass="${CART_MIGRATOR_PASS}" \
    -v cart_rw_pass="${CART_RW_PASS}" \
    -v cart_ro_pass="${CART_RO_PASS}" \
    -v order_migrator_pass="${ORDER_MIGRATOR_PASS}" \
    -v order_rw_pass="${ORDER_RW_PASS}" \
    -v order_ro_pass="${ORDER_RO_PASS}" \
    -v inventory_migrator_pass="${INVENTORY_MIGRATOR_PASS}" \
    -v inventory_rw_pass="${INVENTORY_RW_PASS}" \
    -v inventory_ro_pass="${INVENTORY_RO_PASS}" \
    -v payment_migrator_pass="${PAYMENT_MIGRATOR_PASS}" \
    -v payment_rw_pass="${PAYMENT_RW_PASS}" \
    -v payment_ro_pass="${PAYMENT_RO_PASS}" \
    -v notification_migrator_pass="${NOTIFICATION_MIGRATOR_PASS}" \
    -v notification_rw_pass="${NOTIFICATION_RW_PASS}" \
    -v notification_ro_pass="${NOTIFICATION_RO_PASS}" \
    -f "${DB_ROOT}/roles/01_create_roles_and_databases.sql"

echo "[3/5] Installing PgBouncer SCRAM-SHA-256 auth_query helper in postgres database..."
psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d postgres \
    -f "${DB_ROOT}/roles/03_pgbouncer_auth_lookup.sql"

echo "[4/5] Applying per-database schema isolation and default privileges..."
for svc in "${SERVICES[@]}"; do
    db="${svc}_db"
    psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${db}" \
        -v migrator_role="${svc}_migrator" \
        -v rw_role="${svc}_rw" \
        -v ro_role="${svc}_ro" \
        -f "${DB_ROOT}/roles/02_grant_service_privileges.sql"
done

if [[ "${APPLY_SCHEMAS}" == "true" ]]; then
    echo "[5/5] Applying baseline schemas using each service's dedicated migrator role..."
    idx=1
    for svc in "${SERVICES[@]}"; do
        num=$(printf "%02d" "${idx}")
        upper="${svc^^}"
        pass_var="${upper}_MIGRATOR_PASS"
        db="${svc}_db"
        echo "  -> Applying ${num}_${db}.sql as ${svc}_migrator..."
        PGPASSWORD="${!pass_var}" psql -h "${PGHOST}" -p "${PGPORT}" -U "${svc}_migrator" -d "${db}" \
            -f "${DB_ROOT}/schemas/${num}_${db}.sql"
        idx=$((idx + 1))
    done
fi

if [[ "${APPLY_SEEDS}" == "true" ]]; then
    echo "Applying idempotent product & inventory seed data (136 electronics products)..."
    PGPASSWORD="${PRODUCT_RW_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U product_rw -d product_db \
        -f "${DB_ROOT}/seed/01_seed_products.sql"
    PGPASSWORD="${PRODUCT_RW_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U product_rw -d product_db \
        -f "${DB_ROOT}/seed/03_seed_more_electronics_products.sql"
    PGPASSWORD="${INVENTORY_RW_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U inventory_rw -d inventory_db \
        -f "${DB_ROOT}/seed/02_seed_inventory.sql"
    PGPASSWORD="${INVENTORY_RW_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U inventory_rw -d inventory_db \
        -f "${DB_ROOT}/seed/04_seed_more_electronics_inventory.sql"
fi

echo "Bootstrap completed successfully."
echo "If any passwords were auto-generated, inspect and securely relocate: ${CREDS_OUT} (then shred/delete it)."
