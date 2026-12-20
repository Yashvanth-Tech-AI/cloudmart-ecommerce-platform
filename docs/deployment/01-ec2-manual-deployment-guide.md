# 01. Step-by-Step Manual AWS EC2 Deployment Guide (Ubuntu 24.04 LTS)

This guide maps **every repository file and command to its exact EC2 server** in strict dependency order. No Docker, no Kubernetes, and no RDS/Aurora are used.

---

## Step 1: Provision AWS VPC & Networking Manually
1. Create VPC `10.0.0.0/16` with DNS hostnames and DNS resolution enabled.
2. Create subnets across AZ-a, AZ-b, and AZ-c per [02-aws-networking-and-topology.md](file:///d:/MY%20PROJECTS/3-tier-application/docs/architecture/02-aws-networking-and-topology.md).
3. Attach Internet Gateway (`igw`) to public route table; create NAT Gateway(s) in Public Subnets for private route tables.
4. Create a **Free S3 Gateway VPC Endpoint** (`com.amazonaws.<region>.s3`) attached to all private route tables.
5. Create all Security Groups (`sg-public-alb`, `sg-web-tier`, `sg-internal-alb`, `sg-app-tier`, `sg-redis`, `sg-rabbitmq`, `sg-db-router`, `sg-postgres`, `sg-etcd`, `sg-monitoring`) using SG-to-SG references.
6. Create the two IAM Instance Profiles from [iam-least-privilege-policies.json](file:///d:/MY%20PROJECTS/3-tier-application/infrastructure/security-groups/iam-least-privilege-policies.json).
7. Create an encrypted Amazon S3 bucket (`ecommerce-pg-backups-<ACCOUNT_ID>`, Block Public Access ON, SSE-S3 or KMS enabled) for `pgBackRest`.
8. Create a Route 53 Private Hosted Zone `internal.local` attached to your VPC.

---

## Step 2: Deploy Tier 3 — etcd 3-Node Quorum (`etcd-1`, `etcd-2`, `etcd-3`)
**Servers:** `etcd-1` (AZ-a), `etcd-2` (AZ-b), `etcd-3` (AZ-c)
**Files copied:** `deployment/etcd/`, `scripts/deployment/harden-ubuntu-ec2.sh`
```bash
sudo ./scripts/deployment/harden-ubuntu-ec2.sh
# Install etcd 3.5.x binary to /usr/local/bin/etcd & /usr/local/bin/etcdctl
sudo useradd --system --home /var/lib/etcd --shell /usr/sbin/nologin etcd
sudo mkdir -p /etc/etcd /var/lib/etcd/default && sudo chown -R etcd:etcd /etc/etcd /var/lib/etcd
sudo cp deployment/etcd/etcd.conf.yml.template /etc/etcd/etcd.conf.yml
# Replace __ETCD_NAME__, __NODE_IP__, __ETCD1_IP__, __ETCD2_IP__, __ETCD3_IP__
sudo cp deployment/etcd/etcd.service /etc/systemd/system/etcd.service
sudo systemctl daemon-reload && sudo systemctl enable --now etcd.service
# Verify 3-member quorum:
etcdctl --endpoints=http://<etcd1>:2379,http://<etcd2>:2379,http://<etcd3>:2379 endpoint status --write-out=table
```

---

## Step 3: Deploy Tier 3 — PostgreSQL 16 + Patroni + pgBackRest (`pg-1`, `pg-2`, `pg-3`)
**Servers:** `pg-1` (AZ-a), `pg-2` (AZ-b), `pg-3` (AZ-c) — Attach `CloudMartPostgresBackupRole`
**Files copied:** `deployment/postgres/`, `deployment/patroni/`, `infrastructure/backup/`, `database/`, `scripts/backup/`, `scripts/restore/`
```bash
sudo ./scripts/deployment/harden-ubuntu-ec2.sh
sudo ./deployment/postgres/install-postgres16-patroni.sh
sudo cp deployment/patroni/patroni.yml.template /etc/patroni/patroni.yml
sudo cp infrastructure/backup/pgbackrest.conf.template /etc/pgbackrest/pgbackrest.conf
# Edit placeholders in patroni.yml & pgbackrest.conf on each PG node
sudo chown postgres:postgres /etc/patroni/patroni.yml /etc/pgbackrest/pgbackrest.conf
sudo chmod 0600 /etc/patroni/patroni.yml /etc/pgbackrest/pgbackrest.conf
sudo cp deployment/patroni/patroni.service /etc/systemd/system/patroni.service
sudo systemctl daemon-reload && sudo systemctl enable --now patroni.service
```
Verify cluster on `pg-1`:
```bash
sudo -u postgres /opt/patroni/.venv/bin/patronictl -c /etc/patroni/patroni.yml list
# Expected: 1 Leader (pg-1), 1 Sync Standby (pg-2), 1 Replica (pg-3)
```
Initialize pgBackRest stanza and bootstrap 8 databases + RBAC roles + seed data on the **Primary** (`pg-1`):
```bash
sudo -u postgres pgbackrest --stanza=ecommerce stanza-create
sudo -u postgres pgbackrest --stanza=ecommerce check
sudo -u postgres APPLY_SCHEMAS=true APPLY_SEEDS=true ./database/scripts/bootstrap-databases.sh
# Seed initial admin & demo customer with Argon2id (provide strong passwords via env):
SEED_ADMIN_PASSWORD='<StrongAdminPass!>' SEED_CUSTOMER_PASSWORD='<StrongCustPass!>' \
  AUTH_DB_URL='...' USER_DB_URL='...' python3 database/seed/seed_users.py
# Verify RBAC isolation:
./database/scripts/verify-rbac.sh
```

---

## Step 4: Deploy Tier 3 — HAProxy + PgBouncer (`db-router-1` [, `db-router-2`])
**Files copied:** `deployment/haproxy/`, `deployment/pgbouncer/`
```bash
sudo apt-get update && sudo apt-get install -y haproxy pgbouncer
sudo cp deployment/haproxy/haproxy.cfg /etc/haproxy/haproxy.cfg
# Replace __PG1_IP__, __PG2_IP__, __PG3_IP__
sudo haproxy -c -f /etc/haproxy/haproxy.cfg
sudo systemctl enable --now haproxy.service

sudo cp deployment/pgbouncer/pgbouncer-rw.ini /etc/pgbouncer/
sudo cp deployment/pgbouncer/pgbouncer-ro.ini /etc/pgbouncer/
# Add pgbouncer_auth SCRAM entry to /etc/pgbouncer/userlist.txt (chmod 0600 postgres:postgres)
sudo cp deployment/pgbouncer/pgbouncer-rw.service /etc/systemd/system/
sudo cp deployment/pgbouncer/pgbouncer-ro.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now pgbouncer-rw.service pgbouncer-ro.service
```

---

## Step 5: Deploy Tier 2 Supporting Services — Redis & RabbitMQ
1. **Redis EC2:** `apt install redis-server`, copy `deployment/redis/redis.conf` to `/etc/redis/redis.conf` (set private IP & password), `systemctl enable --now redis-server`.
2. **RabbitMQ EC2:** Install RabbitMQ 3.13+, enable plugins `rabbitmq-plugins enable rabbitmq_prometheus rabbitmq_management`, create vhost `/ecommerce` & app user `ecommerce_app` (delete default `guest` permissions), copy `deployment/rabbitmq/rabbitmq.conf` & `definitions.json` to `/etc/rabbitmq/`, `systemctl enable --now rabbitmq-server`.

---

## Step 6: Deploy Tier 2 — Eight Independent FastAPI Microservices
1. Generate RS256 JWT keypair once: `sudo ./scripts/deployment/generate-jwt-keys.sh /etc/ecommerce/keys`
   - Copy **`jwt_private.pem`** ONLY to the `auth-service` host (`chmod 0640`, `root:ecommerce-auth`).
   - Copy **`jwt_public.pem`** to ALL 8 microservice hosts (`chmod 0644`).
2. On each service EC2 host (or on `app-node-1` & `app-node-2` in Demo Mode), run:
```bash
sudo ./scripts/deployment/deploy-microservice.sh auth-service 8001 /opt/ecommerce-src
sudo ./scripts/deployment/deploy-microservice.sh user-service 8002 /opt/ecommerce-src
sudo ./scripts/deployment/deploy-microservice.sh product-service 8003 /opt/ecommerce-src
sudo ./scripts/deployment/deploy-microservice.sh cart-service 8004 /opt/ecommerce-src
sudo ./scripts/deployment/deploy-microservice.sh order-service 8005 /opt/ecommerce-src
sudo ./scripts/deployment/deploy-microservice.sh inventory-service 8006 /opt/ecommerce-src
sudo ./scripts/deployment/deploy-microservice.sh payment-service 8007 /opt/ecommerce-src
sudo ./scripts/deployment/deploy-microservice.sh notification-service 8008 /opt/ecommerce-src
```
3. Populate each `/etc/ecommerce/<service>.env` with its dedicated DB credentials (`<svc>_rw` / `<svc>_ro`), Redis/RabbitMQ URLs, and Internal ALB URL, then restart:
```bash
sudo systemctl restart ecommerce-auth.service ecommerce-user.service ecommerce-product.service \
  ecommerce-cart.service ecommerce-order.service ecommerce-inventory.service \
  ecommerce-payment.service ecommerce-notification.service
```
4. Create the **Internal ALB** in Private App Subnets with the 8 target groups (`/api/auth/*` -> `:8001` ... `/api/notifications/*` -> `:8008`, health check `/health/ready`).

---

## Step 7: Deploy Tier 1 — Web EC2 (`web-1` AZ-a, `web-2` AZ-b) & Public ALB
**Files copied:** `frontend/`, `deployment/web/`
```bash
sudo ./scripts/deployment/harden-ubuntu-ec2.sh
sudo ./deployment/web/install-web-tier.sh /opt/ecommerce-src
# Set INTERNAL_API_BASE_URL=http://internal-ecommerce-alb.internal.local in /etc/ecommerce/frontend.env
sudo systemctl restart ecommerce-frontend.service
```
Create the **Public ALB** in Public Subnets (HTTPS `:443` with ACM cert, HTTP `:80` redirect -> `:443`, Target Group `tg-web-tier` `:80`, Health Check `/healthz`) and point your Route 53 `A (Alias)` record to the Public ALB.

---

## Step 8: Deploy Monitoring EC2 (`monitoring-1`)
Install Prometheus, Alertmanager, and Grafana on `monitoring-1`; copy `deployment/monitoring/prometheus.yml`, `alerts.yml`, and rendered `alertmanager.yml`; import `infrastructure/monitoring/grafana-dashboard-ecommerce.json` into Grafana. Access Grafana via SSM Port Forwarding:
```bash
aws ssm start-session --target <monitoring-instance-id> \
  --document-name AWS-StartPortForwardingSession \
  --parameters '{"portNumber":["3001"],"localPortNumber":["3001"]}'
```
