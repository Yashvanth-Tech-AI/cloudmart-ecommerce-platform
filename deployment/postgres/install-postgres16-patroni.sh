#!/usr/bin/env bash
# ==============================================================================
# Install PostgreSQL 16 + Patroni + pgaudit + pgBackRest on Ubuntu 24.04 EC2
# Run as root on pg-1 (AZ-a), pg-2 (AZ-b), and pg-3 (AZ-c).
# ==============================================================================
set -euo pipefail

apt-get update -y
apt-get install -y curl ca-certificates gnupg lsb-release python3-venv python3-dev libpq-dev gcc pgbackrest

# Official PGDG APT repository for PostgreSQL 16
install -d /usr/share/postgresql-common/pgdg
curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc --fail \
    https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list

apt-get update -y
apt-get install -y postgresql-16 postgresql-16-pgaudit postgresql-contrib-16

# CRITICAL: Stop & disable Ubuntu's default postgresql service — Patroni manages PG16 exclusively!
systemctl stop postgresql || true
systemctl disable postgresql || true
pg_dropcluster --stop 16 main || true

# Install Patroni into isolated virtualenv
mkdir -p /opt/patroni /etc/patroni /var/lib/postgresql/16/patroni /etc/postgresql/16/certs /var/spool/pgbackrest
python3 -m venv /opt/patroni/.venv
/opt/patroni/.venv/bin/pip install --upgrade pip
/opt/patroni/.venv/bin/pip install "patroni[etcd3]>=3.3.0" psycopg2-binary

# Generate self-signed TLS cert for PostgreSQL if Private CA cert not yet placed
if [[ ! -f /etc/postgresql/16/certs/server.key ]]; then
    openssl req -new -x509 -days 365 -nodes \
        -subj "/CN=$(hostname -f)" \
        -out /etc/postgresql/16/certs/server.crt \
        -keyout /etc/postgresql/16/certs/server.key
fi

chown -R postgres:postgres /opt/patroni /etc/patroni /var/lib/postgresql/16/patroni /etc/postgresql/16/certs /var/spool/pgbackrest
chmod 0700 /var/lib/postgresql/16/patroni
chmod 0600 /etc/postgresql/16/certs/server.key

echo "PostgreSQL 16 + Patroni + pgaudit + pgBackRest installed!"
echo "Next steps:"
echo "  1. Populate /etc/patroni/patroni.yml from deployment/patroni/patroni.yml.template"
echo "  2. Populate /etc/pgbackrest/pgbackrest.conf from infrastructure/backup/pgbackrest.conf.template"
echo "  3. Copy deployment/patroni/patroni.service to /etc/systemd/system/ and run:"
echo "     systemctl daemon-reload && systemctl enable --now patroni.service"
