#!/usr/bin/env bash
# ==============================================================================
# pgBackRest Point-in-Time Recovery (PITR) Procedure — PostgreSQL 16 + Patroni
# ==============================================================================
# WARNING: Destructive recovery operation! Always test restores on an isolated
# staging EC2 instance first. NEVER run against a live healthy production primary.
#
# Usage:
#   sudo -u postgres ./pgbackrest-pitr-restore.sh "2026-12-17 10:15:00+00"
# ==============================================================================
set -euo pipefail

TARGET_TIME="${1:-}"
STANZA="${PGBACKREST_STANZA:-ecommerce}"
PGDATA="/var/lib/postgresql/16/patroni"

if [[ -z "${TARGET_TIME}" ]]; then
    echo "Usage: $0 '<YYYY-MM-DD HH:MM:SS+00>'" >&2
    echo "Available backups:"
    pgbackrest --stanza="${STANZA}" info
    exit 1
fi

echo "=== PITR Recovery Plan ==="
echo "Stanza:      ${STANZA}"
echo "PGDATA:      ${PGDATA}"
echo "Target Time: ${TARGET_TIME}"
echo ""
echo "PREREQUISITES (manual operator verification):"
echo "  1. Stop Patroni on ALL cluster nodes: sudo systemctl stop patroni"
echo "  2. Clear stale cluster state in etcd ONLY if rebuilding whole cluster:"
echo "     patronictl -c /etc/patroni/patroni.yml remove ecommerce-pg16-cluster"
echo ""
read -r -p "Type RESTORE-CONFIRM to proceed on this host: " CONFIRM
if [[ "${CONFIRM}" != "RESTORE-CONFIRM" ]]; then
    echo "Aborted."
    exit 1
fi

pgbackrest --stanza="${STANZA}" \
    --delta \
    --type=time \
    --target="${TARGET_TIME}" \
    --target-action=promote \
    restore

echo "Restore completed into ${PGDATA}."
echo "Next steps:"
echo "  1. Start Patroni on this recovery primary: sudo systemctl start patroni"
echo "  2. Verify data integrity at target timestamp and check 'patronictl list'"
echo "  3. Start Patroni on replica nodes so they re-sync cleanly via pg_rewind/basebackup"
