#!/usr/bin/env bash
# ==============================================================================
# pgBackRest Automated Backup & Verification Script (PostgreSQL 16 -> S3)
# ==============================================================================
# Usage (run as postgres user via cron on Primary / standby):
#   /opt/ecommerce/scripts/backup/pgbackrest-backup.sh full   # Weekly Sunday 02:00 UTC
#   /opt/ecommerce/scripts/backup/pgbackrest-backup.sh diff   # Daily Mon-Sat 02:00 UTC
#   /opt/ecommerce/scripts/backup/pgbackrest-backup.sh incr   # Optional every 6h
# ==============================================================================
set -euo pipefail

BACKUP_TYPE="${1:-diff}"
STANZA="${PGBACKREST_STANZA:-ecommerce}"
PROM_TEXTFILE="${PROM_TEXTFILE:-/var/lib/node_exporter/textfile_collector/pgbackrest.prom}"

# Only execute backup from the active Patroni Primary (skip cleanly on replicas)
IS_IN_RECOVERY="$(psql -tAc 'SELECT pg_is_in_recovery();' 2>/dev/null || echo 't')"
if [[ "${IS_IN_RECOVERY}" == "t" ]]; then
    echo "Node is a standby replica; skipping primary backup trigger."
    exit 0
fi

echo "[$(date -Is)] Starting pgBackRest '${BACKUP_TYPE}' backup for stanza '${STANZA}'..."
pgbackrest --stanza="${STANZA}" --type="${BACKUP_TYPE}" backup
pgbackrest --stanza="${STANZA}" check
pgbackrest --stanza="${STANZA}" info

# Export Prometheus timestamp metric if node_exporter textfile collector is configured
if [[ -d "$(dirname "${PROM_TEXTFILE}")" ]]; then
    NOW_EPOCH="$(date +%s)"
    cat <<EOF > "${PROM_TEXTFILE}.tmp"
# HELP pgbackrest_last_backup_success_timestamp_seconds Unix timestamp of last verified pgBackRest backup
# TYPE pgbackrest_last_backup_success_timestamp_seconds gauge
pgbackrest_last_backup_success_timestamp_seconds{stanza="${STANZA}",type="${BACKUP_TYPE}"} ${NOW_EPOCH}
EOF
    mv "${PROM_TEXTFILE}.tmp" "${PROM_TEXTFILE}"
fi

echo "[$(date -Is)] pgBackRest '${BACKUP_TYPE}' backup and verification succeeded."
