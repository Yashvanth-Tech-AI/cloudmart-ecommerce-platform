# 02. AWS Networking, Load Balancing & Deployment Topology

> **Constraint Reminder:** No AWS resources are created automatically by this repository. Use this specification to manually provision the VPC, subnets, route tables, security groups, load balancers, and Ubuntu 24.04 LTS EC2 instances in your AWS account.

---

## 1. VPC & Subnet Architecture (`10.0.0.0/16`)

### Recommended Production 3-AZ Subnet Allocation

| Subnet Tier | AZ-a (`us-east-1a`) | AZ-b (`us-east-1b`) | AZ-c (`us-east-1c`) | Route Table | Public IP on Launch |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **Public Subnets** (Public ALB, NAT GWs) | `10.0.0.0/24` | `10.0.1.0/24` | `10.0.2.0/24` | `rt-public` (`0.0.0.0/0 -> igw`) | Yes (ALB/NAT ENIs) |
| **Private Web Subnets** (Next.js + Nginx) | `10.0.10.0/24` | `10.0.11.0/24` | `10.0.12.0/24` | `rt-private-az*` (`0.0.0.0/0 -> nat-az*`) | **No** |
| **Private App Subnets** (FastAPI, Internal ALB, Redis, RabbitMQ) | `10.0.20.0/24` | `10.0.21.0/24` | `10.0.22.0/24` | `rt-private-az*` (`0.0.0.0/0 -> nat-az*`) | **No** |
| **Private DB Subnets** (PostgreSQL, Patroni, etcd, HAProxy, PgBouncer) | `10.0.30.0/24` | `10.0.31.0/24` | `10.0.32.0/24` | `rt-private-az*` (or isolated + S3 Gateway Endpoint) | **No** |

> **S3 Gateway VPC Endpoint (Free!):** Create an AWS VPC Gateway Endpoint for `com.amazonaws.<region>.s3` attached to all private route tables. This routes `pgBackRest` WAL archiving and backups directly to S3 **without incurring NAT Gateway per-GB data processing charges**.

### Network Topology Diagram

```mermaid
flowchart TB
    Internet(("Internet")) --> IGW["Internet Gateway"]
    IGW --> PubA["Public Subnet AZ-a\n10.0.0.0/24\nPublic ALB ENI + NAT GW-a"]
    IGW --> PubB["Public Subnet AZ-b\n10.0.1.0/24\nPublic ALB ENI + NAT GW-b"]

    PubA --> WebA["Private Web AZ-a\n10.0.10.0/24\nWeb EC2 #1 (ASG)"]
    PubB --> WebB["Private Web AZ-b\n10.0.11.0/24\nWeb EC2 #2 (ASG)"]

    WebA & WebB --> IntALB["Internal ALB\n(Private App Subnets AZ-a & AZ-b)"]

    IntALB --> AppA["Private App AZ-a\n10.0.20.0/24\nMicroservices + Redis + RabbitMQ"]
    IntALB --> AppB["Private App AZ-b\n10.0.21.0/24\nMicroservices + Monitoring"]

    AppA & AppB --> DBA["Private DB AZ-a\n10.0.30.0/24\nPG Primary + Patroni + etcd-1\n+ HAProxy/PgBouncer"]
    AppA & AppB --> DBB["Private DB AZ-b\n10.0.31.0/24\nPG Replica 1 + Patroni + etcd-2"]
    AppA & AppB --> DBC["Private DB AZ-c\n10.0.32.0/24\nPG Replica 2 + Patroni + etcd-3"]

    DBA & DBB & DBC -.->|"Free S3 Gateway Endpoint"| S3[("Amazon S3\npgBackRest Repo")]
```

---

## 2. Load Balancer Routing Design

### A. Public Application Load Balancer (`ecommerce-public-alb`)
- **Scheme:** Internet-facing, deployed in Public Subnets (AZ-a, AZ-b).
- **Listeners:**
  - `HTTP :80` -> Permanent `301` redirect to `HTTPS :443`.
  - `HTTPS :443` -> TLS 1.3 policy (`ELBSecurityPolicy-TLS13-1-2-2021-06`) with AWS ACM Certificate -> Forward to Target Group `tg-web-tier` (`HTTP :80` on Web EC2 Nginx).
- **Health Check:** `GET /healthz`, Interval `15s`, Timeout `5s`, Healthy threshold `2`, Unhealthy threshold `3`.
- **Cross-Zone Load Balancing:** Enabled.
- **Deregistration Delay:** `30s` (graceful in-flight request drain).

### B. Internal Application Load Balancer (`ecommerce-internal-alb`)
- **Scheme:** Internal-facing, deployed in Private App Subnets (AZ-a, AZ-b).
- **Access:** Restricted via Security Group strictly to `sg-web-tier` and `sg-app-tier` (for inter-service HTTP calls). Never publicly accessible.
- **Path-Based Routing Table (Listener `:80` or internal TLS `:443`):**

| Priority | Path Pattern | Target Group | Backend Port | Health Check Path |
| :---: | :--- | :--- | :---: | :--- |
| 10 | `/api/auth/*` | `tg-auth-service` | `8001` | `/health/ready` |
| 20 | `/api/users/*` | `tg-user-service` | `8002` | `/health/ready` |
| 30 | `/api/products/*` | `tg-product-service` | `8003` | `/health/ready` |
| 40 | `/api/cart/*` | `tg-cart-service` | `8004` | `/health/ready` |
| 50 | `/api/orders/*` | `tg-order-service` | `8005` | `/health/ready` |
| 60 | `/api/inventory/*` | `tg-inventory-service` | `8006` | `/health/ready` |
| 70 | `/api/payments/*` | `tg-payment-service` | `8007` | `/health/ready` |
| 80 | `/api/notifications/*` | `tg-notification-service` | `8008` | `/health/ready` |
| Default | `*` | Fixed Response `404` | — | — |

> **ALB Path-Preservation Design Note:** AWS ALB forwards the full path (e.g. `/api/products/featured`) to target groups without path rewriting. Every FastAPI service mounts its routes at `/api/<domain>` as its primary path AND aliases `/<domain>` for direct/local access, ensuring 100% compatibility with AWS Internal ALB out of the box.

---

## 3. Security Group Matrix (Least Privilege)

All ingress rules reference **Security Group IDs** (not wide CIDR ranges), except the Public ALB HTTPS/HTTP listeners. Administrative shell access uses **AWS Systems Manager (SSM) Session Manager** (no inbound SSH port `22` required).

| Security Group | Allowed Inbound (Source -> Port) | Allowed Outbound |
| :--- | :--- | :--- |
| `sg-public-alb` | `0.0.0.0/0` -> TCP `80, 443` | `sg-web-tier` -> TCP `80` |
| `sg-web-tier` | `sg-public-alb` -> TCP `80`<br>`sg-monitoring` -> TCP `9100` (Node Exporter) | `sg-internal-alb` -> TCP `80`<br>`0.0.0.0/0` -> TCP `443` (SSM/apt via NAT) |
| `sg-internal-alb` | `sg-web-tier` -> TCP `80`<br>`sg-app-tier` -> TCP `80` | `sg-app-tier` -> TCP `8001-8008` |
| `sg-app-tier` | `sg-internal-alb` -> TCP `8001-8008`<br>`sg-monitoring` -> TCP `8001-8008, 9100` | `sg-internal-alb` -> TCP `80`<br>`sg-db-router` -> TCP `6432, 6433`<br>`sg-redis` -> TCP `6379`<br>`sg-rabbitmq` -> TCP `5672`<br>`0.0.0.0/0` -> TCP `443, 587` (SSM/SES via NAT) |
| `sg-redis` | `sg-app-tier` -> TCP `6379`<br>`sg-monitoring` -> TCP `9121, 9100` | `0.0.0.0/0` -> TCP `443` (SSM/updates) |
| `sg-rabbitmq` | `sg-app-tier` -> TCP `5672`<br>`sg-monitoring` -> TCP `15692, 9100` | `0.0.0.0/0` -> TCP `443` (SSM/updates) |
| `sg-db-router` (HAProxy + PgBouncer) | `sg-app-tier` -> TCP `6432, 6433`<br>`sg-monitoring` -> TCP `8404, 9127, 9100` | `sg-postgres` -> TCP `5432, 8008`<br>`0.0.0.0/0` -> TCP `443` |
| `sg-postgres` (PostgreSQL + Patroni) | `sg-db-router` -> TCP `5432, 8008`<br>`sg-postgres` (self) -> TCP `5432, 8008` (replication & Patroni API)<br>`sg-monitoring` -> TCP `9187, 9100, 8008` | `sg-postgres` (self) -> TCP `5432, 8008`<br>`sg-etcd` -> TCP `2379`<br>S3 Prefix List -> TCP `443` (pgBackRest) |
| `sg-etcd` | `sg-etcd` (self) -> TCP `2380` (peer)<br>`sg-postgres` -> TCP `2379` (client)<br>`sg-monitoring` -> TCP `2379, 9100` | `sg-etcd` (self) -> TCP `2380`<br>`0.0.0.0/0` -> TCP `443` |
| `sg-monitoring` | SSM Port Forwarding only (no public Grafana/Prometheus exposure!) | `sg-web-tier`, `sg-app-tier`, `sg-redis`, `sg-rabbitmq`, `sg-db-router`, `sg-postgres`, `sg-etcd` -> Exporter ports<br>`0.0.0.0/0` -> TCP `587, 443` (Alertmanager SES) |

---

## 4. Route 53 DNS & ACM TLS

- **Public Hosted Zone:** `shop.example.com`
  - `A (Alias)` -> `ecommerce-public-alb` DNS name (`Evaluate Target Health: Yes`).
- **Private Hosted Zone (attached to VPC):** `internal.local`
  - `internal-ecommerce-alb.internal.local` -> CNAME/Alias to Internal ALB.
  - `pgbouncer.internal.local` -> Private IP(s) of DB Router EC2 (or internal NLB fronting HAProxy/PgBouncer).
  - `redis.internal.local` -> Private IP of Redis EC2.
  - `rabbitmq.internal.local` -> Private IP of RabbitMQ EC2.
  - `pg1.internal.local`, `pg2.internal.local`, `pg3.internal.local`, `etcd1.internal.local`, `etcd2.internal.local`, `etcd3.internal.local`.
- **ACM Certificate:** Request a public certificate in AWS Certificate Manager for `shop.example.com` (and `www.shop.example.com`) using DNS validation via Route 53, and attach it to the Public ALB `:443` listener.

---

## 5. Auto Scaling Group (ASG) Architecture

| Tier / Service | ASG? | Min / Desired / Max | AZ Spread | Health Check | Scaling Policies |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **Web Tier** (`asg-web-tier`) | Yes | `2 / 2 / 6` | AZ-a, AZ-b | **ELB** (`/healthz`) + Grace `180s` | Target tracking: Avg CPU `60%` & ALB RequestCountPerTarget `500/min` |
| **Each Microservice** (8 independent ASGs in prod, e.g. `asg-product-service`, `asg-order-service`) | Yes | Prod: `2 / 2 / 6`<br>Demo: `1 / 1 / 2` | AZ-a, AZ-b | **ELB** (`/health/ready`) + Grace `120s` | Target tracking: CPU `65%`, CloudWatch Agent Memory `75%` |
| **PostgreSQL + Patroni, etcd, RabbitMQ, Redis** | **NO** | Fixed stateful nodes | AZ-a, AZ-b, AZ-c | Patroni / etcd / Prometheus | **Never** attach stateless EC2 Auto Scaling to stateful PostgreSQL/etcd clusters (risk of quorum loss, data divergence, and uncoordinated timeline splits). |

> **FastAPI Health Integration:** Standard EC2 status checks only verify VM hypervisor health, not whether Uvicorn/FastAPI is alive or connected to PostgreSQL. Always set ASG `HealthCheckType = ELB` pointing to each service's `/health/ready` endpoint, and configure systemd `ExecStop` + ALB deregistration delay (`30s`) for zero-downtime scale-in.

---

## 6. Exact Server-to-Repository Deployment Mapping

This table defines **exactly** which repository directories, systemd units, and Linux service accounts belong on each EC2 server role:

| EC2 Server Role | Linux User | Repo Folders Copied to Server | systemd Units Enabled | Listening Ports |
| :--- | :--- | :--- | :--- | :--- |
| **Web EC2 (`web-1`, `web-2`)** | `ecommerce-web` | `frontend/`, `deployment/web/` | `ecommerce-frontend.service`, `nginx.service`, `node_exporter.service` | `80` (Nginx), `127.0.0.1:3000` (Next.js), `9100` |
| **App EC2 — Auth** *(or shared App host in demo)* | `ecommerce-auth` | `backend/auth-service/`, `shared/`, `deployment/microservices/auth-service/` | `ecommerce-auth.service`, `node_exporter.service` | `8001`, `9100` |
| **App EC2 — User** | `ecommerce-user` | `backend/user-service/`, `shared/`, `deployment/microservices/user-service/` | `ecommerce-user.service`, `node_exporter.service` | `8002`, `9100` |
| **App EC2 — Product** | `ecommerce-product` | `backend/product-service/`, `shared/`, `deployment/microservices/product-service/` | `ecommerce-product.service`, `node_exporter.service` | `8003`, `9100` |
| **App EC2 — Cart** | `ecommerce-cart` | `backend/cart-service/`, `shared/`, `deployment/microservices/cart-service/` | `ecommerce-cart.service`, `node_exporter.service` | `8004`, `9100` |
| **App EC2 — Order** | `ecommerce-order` | `backend/order-service/`, `shared/`, `deployment/microservices/order-service/` | `ecommerce-order.service`, `node_exporter.service` | `8005`, `9100` |
| **App EC2 — Inventory** | `ecommerce-inventory` | `backend/inventory-service/`, `shared/`, `deployment/microservices/inventory-service/` | `ecommerce-inventory.service`, `node_exporter.service` | `8006`, `9100` |
| **App EC2 — Payment** | `ecommerce-payment` | `backend/payment-service/`, `shared/`, `deployment/microservices/payment-service/` | `ecommerce-payment.service`, `node_exporter.service` | `8007`, `9100` |
| **App EC2 — Notification** | `ecommerce-notification` | `backend/notification-service/`, `shared/`, `deployment/microservices/notification-service/` | `ecommerce-notification.service`, `node_exporter.service` | `8008`, `9100` |
| **Redis EC2** | `redis` | `deployment/redis/` | `redis-server.service`, `redis_exporter.service`, `node_exporter.service` | `6379`, `9121`, `9100` |
| **RabbitMQ EC2** | `rabbitmq` | `deployment/rabbitmq/` | `rabbitmq-server.service`, `node_exporter.service` | `5672`, `15692`, `9100` |
| **DB Router EC2 (`db-router-1`, `2`)** | `haproxy`, `postgres` | `deployment/haproxy/`, `deployment/pgbouncer/` | `haproxy.service`, `pgbouncer.service`, `pgbouncer_exporter.service`, `node_exporter.service` | `5000`, `5001`, `6432`, `6433`, `8404`, `9100` |
| **PostgreSQL EC2 (`pg-1`, `pg-2`, `pg-3`)** | `postgres` | `database/`, `deployment/postgres/`, `deployment/patroni/`, `scripts/backup/`, `scripts/restore/` | `patroni.service`, `postgres_exporter.service`, `node_exporter.service` | `5432`, `8008`, `9187`, `9100` |
| **etcd EC2 (`etcd-1`, `etcd-2`, `etcd-3`)** | `etcd` | `deployment/etcd/` | `etcd.service`, `node_exporter.service` | `2379`, `2380`, `9100` |
| **Monitoring EC2** | `prometheus`, `grafana` | `deployment/monitoring/`, `infrastructure/monitoring/` | `prometheus.service`, `alertmanager.service`, `grafana-server.service`, `node_exporter.service` | `9090`, `9093`, `3001`, `9100` |
