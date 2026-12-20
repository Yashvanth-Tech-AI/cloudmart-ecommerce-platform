# 01. Backup & Disaster Recovery Runbook (pgBackRest + Amazon S3)

> **Golden DBA Rule:** Streaming replication (`Patroni`) provides **High Availability**, NOT backups. An accidental `DROP TABLE` or `DELETE FROM orders` without a `WHERE` clause replicates to every standby in milliseconds. Off-instance encrypted backups + continuous WAL archiving in S3 are mandatory.

---

## 1. Recovery Objectives (RPO & RTO)

| Failure Scenario | Target RPO | Target RTO | Mechanism |
| :--- | :---: | :---: | :--- |
| **PostgreSQL Primary EC2 Crash / AZ Outage** | **0 seconds** (sync standby) | **15–30 seconds** | Patroni + etcd automatic failover + HAProxy `:5000` health-check switch |
| **PostgreSQL Read Replica Failure** | 0 seconds | **< 10 seconds** | HAProxy ejects unhealthy replica from `:5001`; traffic shifts to remaining replica |
| **Accidental Data Deletion / Bad Migration** | **< 5 minutes** (WAL archive timeout) | **15–45 minutes** | `pgBackRest` Point-in-Time Recovery (PITR) from S3 to timestamp right before error |
| **Complete DB Cluster Loss (All PG Nodes)** | **< 5 minutes** | **30–60 minutes** | Launch fresh PG16 EC2 nodes -> `pgBackRest restore` from S3 -> re-bootstrap Patroni replicas |

---

## 2. Backup Schedule & Retention Policy

Install on PostgreSQL nodes as `postgres` crontab (`crontab -u postgres -e`):
```cron
# Weekly Full Backup every Sunday at 02:00 UTC
0 2 * * 0 /opt/ecommerce/scripts/backup/pgbackrest-backup.sh full >> /var/log/pgbackrest/cron.log 2>&1

# Daily Differential Backup Monday-Saturday at 02:00 UTC
0 2 * * 1-6 /opt/ecommerce/scripts/backup/pgbackrest-backup.sh diff >> /var/log/pgbackrest/cron.log 2>&1
```
- **Continuous WAL Archiving:** `archive_command = 'pgbackrest --stanza=ecommerce archive-push %p'` with `archive_timeout = 300s`.
- **Retention:** 4 weekly full backups + 14 daily differentials (~28-day continuous PITR window) stored AES-256-CBC encrypted in Amazon S3 via the free S3 Gateway VPC Endpoint.
- **Backup Verification:** Every cron execution runs `pgbackrest --stanza=ecommerce check` and updates Prometheus metric `pgbackrest_last_backup_success_timestamp_seconds`. Perform a monthly restore drill onto an isolated staging EC2 instance to verify actual recoverability.

---

## 3. Recovery Procedures

### Scenario A: Automatic Primary Failure & Controlled Old-Primary Rejoin
1. Verify failover completed: `patronictl -c /etc/patroni/patroni.yml list` (confirm new Leader + timeline incremented).
2. Confirm HAProxy `:5000` routes writes to new Leader: `curl -s http://db-router1.internal.local:8404/stats`.
3. When old Primary EC2 returns, Patroni automatically executes **`pg_rewind`** (enabled via `wal_log_hints: on` + `use_pg_rewind: true`) and rejoins it safely as a standby replica without full rebuild.

### Scenario B: Complete Database Cluster Failure (Restore from S3)
1. Provision fresh PostgreSQL 16 + Patroni EC2 nodes (`pg-1`, `pg-2`, `pg-3`) using `install-postgres16-patroni.sh` with the `CloudMartPostgresBackupRole` IAM profile and `/etc/pgbackrest/pgbackrest.conf`.
2. Ensure etcd quorum is healthy and remove stale Patroni DCS state: `patronictl -c /etc/patroni/patroni.yml remove ecommerce-pg16-cluster`.
3. On `pg-1`, restore latest consistent backup from S3:
   ```bash
   sudo -u postgres pgbackrest --stanza=ecommerce --delta restore
   ```
4. Start `patroni.service` on `pg-1` (promotes to primary), verify all 8 databases (`auth_db`..`notification_db`), then start `patroni.service` on `pg-2` and `pg-3` so they stream-clone from `pg-1`.

### Scenario C: Accidental Table/Row Deletion (Point-in-Time Recovery)
1. Identify the exact UTC timestamp immediately before the accidental deletion (via `pgaudit` logs or application logs).
2. **Do NOT overwrite the live primary blindly.** Launch an isolated recovery EC2 instance with PostgreSQL 16 + pgBackRest configured against the same S3 bucket (read-only restore).
3. Run [pgbackrest-pitr-restore.sh](file:///d:/MY%20PROJECTS/3-tier-application/scripts/restore/pgbackrest-pitr-restore.sh) with the target timestamp (e.g., `"2026-12-17 10:14:55+00"`).
4. Extract only the deleted rows/table via `pg_dump` and safely restore them into the production database—or promote the recovered cluster if full rollback is required.
