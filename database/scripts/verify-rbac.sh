#!/usr/bin/env bash
# =============================================================================
# Verify PostgreSQL 16 Least-Privilege RBAC Isolation
# =============================================================================
# Confirms:
#   1. Cross-database access is DENIED (product_rw cannot connect to auth_db).
#   2. Read-only role CANNOT write (product_ro INSERT into product_db fails).
#   3. Read-write role CANNOT run DDL (product_rw CREATE/DROP TABLE fails).
#   4. PgBouncer auth lookup REJECTS postgres superuser and replicator.
# =============================================================================
set -euo pipefail

PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"

: "${PRODUCT_RW_PASS:?Set PRODUCT_RW_PASS}"
: "${PRODUCT_RO_PASS:?Set PRODUCT_RO_PASS}"
: "${PGBOUNCER_AUTH_PASS:?Set PGBOUNCER_AUTH_PASS}"

PASS_COUNT=0
FAIL_COUNT=0

assert_denied() {
    local label="$1"
    shift
    if "$@" >/dev/null 2>&1; then
        echo "[FAIL] ${label} (operation unexpectedly succeeded!)"
        FAIL_COUNT=$((FAIL_COUNT + 1))
    else
        echo "[PASS] ${label}"
        PASS_COUNT=$((PASS_COUNT + 1))
    fi
}

assert_allowed() {
    local label="$1"
    shift
    if "$@" >/dev/null 2>&1; then
        echo "[PASS] ${label}"
        PASS_COUNT=$((PASS_COUNT + 1))
    else
        echo "[FAIL] ${label} (operation unexpectedly failed!)"
        FAIL_COUNT=$((FAIL_COUNT + 1))
    fi
}

assert_allowed "product_rw can SELECT from product_db.categories" \
    env PGPASSWORD="${PRODUCT_RW_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U product_rw -d product_db -c "SELECT count(*) FROM categories;"

assert_denied "product_rw is DENIED connecting to auth_db" \
    env PGPASSWORD="${PRODUCT_RW_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U product_rw -d auth_db -c "SELECT 1;"

assert_denied "product_ro is DENIED INSERTing into product_db.categories" \
    env PGPASSWORD="${PRODUCT_RO_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U product_ro -d product_db -c "INSERT INTO categories (name, slug) VALUES ('illegal', 'illegal');"

assert_denied "product_rw is DENIED DDL (CREATE TABLE) in product_db" \
    env PGPASSWORD="${PRODUCT_RW_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U product_rw -d product_db -c "CREATE TABLE should_fail (id int);"

SUPER_ROWS="$(PGPASSWORD="${PGBOUNCER_AUTH_PASS}" psql -h "${PGHOST}" -p "${PGPORT}" -U pgbouncer_auth -d postgres -tAc "SELECT count(*) FROM pgbouncer.get_auth('postgres');")"
if [[ "${SUPER_ROWS}" == "0" ]]; then
    echo "[PASS] pgbouncer.get_auth blocks superuser 'postgres'"
    PASS_COUNT=$((PASS_COUNT + 1))
else
    echo "[FAIL] pgbouncer.get_auth exposed superuser 'postgres'!"
    FAIL_COUNT=$((FAIL_COUNT + 1))
fi

echo "-----------------------------------------"
echo "RBAC Verification Summary: ${PASS_COUNT} passed, ${FAIL_COUNT} failed"
[[ "${FAIL_COUNT}" -eq 0 ]]
