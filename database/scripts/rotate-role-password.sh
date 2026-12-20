#!/usr/bin/env bash
# =============================================================================
# Rotate a PostgreSQL 16 Service Role Password (SCRAM-SHA-256)
# =============================================================================
# Usage:
#   ./database/scripts/rotate-role-password.sh product_rw
#
# Safe Operational Procedure:
#   1. Generates a new 32-char password (or reads NEW_ROLE_PASSWORD from env).
#   2. Updates the role password in PostgreSQL using SCRAM-SHA-256.
#   3. Prints instructions to update /etc/ecommerce/<svc>.env and reload service.
#   Note: PgBouncer uses dynamic auth_query (pgbouncer.get_auth), so PgBouncer
#   picks up the new SCRAM verifier automatically without editing userlist.txt.
# =============================================================================
set -euo pipefail

ROLE_NAME="${1:-}"
if [[ -z "${ROLE_NAME}" ]]; then
    echo "Usage: $0 <role_name>  (e.g., product_rw)" >&2
    exit 1
fi

if [[ ! "${ROLE_NAME}" =~ ^[a-z0-9_]+$ ]]; then
    echo "ERROR: Invalid role name '${ROLE_NAME}'." >&2
    exit 1
fi

if [[ "${ROLE_NAME}" == "postgres" ]]; then
    echo "ERROR: Refusing to rotate superuser via app script." >&2
    exit 1
fi

PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-postgres}"

NEW_PASS="${NEW_ROLE_PASSWORD:-$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32)}"

psql -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d postgres -v ON_ERROR_STOP=1 \
    -v target_role="${ROLE_NAME}" \
    -v new_pass="${NEW_PASS}" <<'SQL'
SET password_encryption = 'scram-sha-256';
ALTER ROLE :"target_role" WITH PASSWORD :'new_pass';
SQL

echo "Successfully rotated SCRAM-SHA-256 password for role '${ROLE_NAME}'."
echo "Next steps:"
echo "  1. Update the corresponding secret in AWS Secrets Manager / /etc/ecommerce/<service>.env"
echo "  2. Reload/restart the microservice: sudo systemctl restart ecommerce-<service>.service"
echo "  3. Verify readiness: curl -fsS http://127.0.0.1:<port>/health/ready"
