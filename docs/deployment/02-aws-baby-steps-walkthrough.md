# Complete Baby-Steps AWS Cloud Setup Guide (From Zero to Live Production-Style Platform)

This handbook walks you through **every single step** to deploy your complete **CloudMart 3-Tier Microservices Platform** onto AWS manually — explaining **what to click/run** AND **why each component exists** in real-world cloud architecture.

> **Important Constraints Preserved:**
> - **No Docker / Kubernetes** — Native Ubuntu 24.04 LTS EC2 servers with hardened `systemd` services.
> - **No AWS RDS / Aurora** — Self-managed PostgreSQL 16 + Patroni + 3-node etcd + HAProxy + PgBouncer + pgBackRest to S3.
> - **Zero Public Backend Exposure** — Only the Public ALB has a public IP; all Web, App, Cache, Queue, DB, and Monitoring servers live in **Private Subnets** accessed via **AWS Systems Manager (SSM) Session Manager** (no public SSH port 22).

---

## Before You Start: EC2 Footprint (Dedicated 1-Service-Per-EC2 Architecture) & Budget Plan

In this architecture, **every single one of the 8 FastAPI microservices runs on its own dedicated Ubuntu 24.04 EC2 instance** — proving true fault isolation, independent scaling, and independent deployments:

| Option | EC2 Count | Best For | Breakdown |
| :--- | :---: | :--- | :--- |
| **A. Dedicated Microservices Standard Topology** *(Used in this guide)* | **17 EC2s** | Full true-microservices demo, portfolio walkthrough, technical interviews | **2** Web EC2s (`web-1`, `web-2`) + **8** dedicated Microservice EC2s (`auth-ec2` through `notification-ec2`) + **1** Redis EC2 (`redis-1`) + **1** RabbitMQ EC2 (`rabbitmq-1`) + **1** DB Router (`db-router-1`) + **3** DB/etcd nodes (`pg-1`, `pg-2`, `etcd-3`) + **1** Monitoring EC2 (`monitoring-1`) |
| **B. Scaled Enterprise Multi-AZ Production** | **28+ EC2s** | High-traffic production | Adds 2+ instances per microservice behind 8 separate ASGs, 3 NAT Gateways, 2 DB Routers behind Internal NLB, 3 dedicated PG + 3 dedicated etcd nodes, and clustered Redis/RabbitMQ |

> **Cost Warning:** Running 17 `t3.micro`/`t3.small` EC2s + NAT Gateway (~\$33/month) + 2 ALBs (~\$33/month) 24/7 exceeds the AWS Free Tier. Always set an AWS Budget Alert in Phase 0, **stop all EC2 instances** when not actively testing/demoing (Phase 14), and delete NAT Gateways/ALBs during multi-day breaks.

---

## PHASE 0: AWS Account Prep, Region & Billing Guardrails

### Step 0.1 — Pick ONE AWS Region (Stick to it for everything)
- Select **`us-east-1` (N. Virginia)** (or `ap-south-1` Mumbai — both have 3+ Availability Zones: `a`, `b`, `c`).
- **Why:** VPCs, Subnets, ALBs, Security Groups, and EC2 instances are region-scoped. Picking a region with at least 3 AZs lets you place a true 3-node etcd quorum across 3 physically separate data centers.

### Step 0.2 — Set a Monthly Cost Budget Alert
1. Go to **AWS Billing and Cost Management → Budgets → Create budget → Zero-spend or Monthly cost budget** (e.g., `\$25/month`).
2. Add your email address to receive alerts at 50%, 80%, and 100%.
- **Why:** Prevents accidental surprise charges from running NAT Gateways, ALBs, or forgotten EC2 instances.

### Step 0.3 — Push Your Repository to GitHub (or Package a Tarball to S3)
Your private EC2 instances need to download your project source code (`frontend/`, `backend/`, `shared/`, `database/`, `deployment/`, `scripts/`).
- Push this repo to a **private or public GitHub repository** (remember `.env`, `secrets/`, and `logs/` are already in `.gitignore` so no local secrets leak!).
- **Why:** Cloning from Git (or downloading a clean release archive from S3) keeps deployments repeatable and avoids copying huge local `.venv` or `node_modules` folders across the network.

---

## PHASE 1: VPC, Subnets, Internet Gateway, NAT Gateway & S3 Endpoint

This phase builds your **private cloud network foundation** — the 3-tier isolation perimeter.

### Step 1.1 — Create the VPC
1. Go to **VPC → Your VPCs → Create VPC** (choose **VPC only** so you learn and control every subnet & route table).
2. Name: `cloudmart-vpc`
3. IPv4 CIDR block: **`10.0.0.0/16`** (gives 65,536 private IP addresses).
4. After creating, select `cloudmart-vpc` → **Actions → Edit VPC settings** → check **Enable DNS hostnames** and **Enable DNS resolution** → Save.
- **Why:** A custom VPC gives full control over IP ranges and routing. Enabling DNS hostnames/resolution is **mandatory** for Route 53 Private Hosted Zones (`internal.local`) and AWS SSM endpoints to resolve inside private subnets.

### Step 1.2 — Create Subnets Across 3 Tiers & Availability Zones
Go to **VPC → Subnets → Create subnet** (select `cloudmart-vpc`) and create these subnets:

| Subnet Name | Availability Zone | CIDR Block | Auto-Assign Public IP? | What Lives Here |
| :--- | :---: | :---: | :---: | :--- |
| `sub-public-a` | AZ-a | `10.0.0.0/24` | Yes | Public ALB ENI, NAT Gateway A |
| `sub-public-b` | AZ-b | `10.0.1.0/24` | Yes | Public ALB ENI, (NAT Gateway B in prod) |
| `sub-web-a` | AZ-a | `10.0.10.0/24` | **No** | Web EC2 #1 (Next.js + Nginx) |
| `sub-web-b` | AZ-b | `10.0.11.0/24` | **No** | Web EC2 #2 (Next.js + Nginx) |
| `sub-app-a` | AZ-a | `10.0.20.0/24` | **No** | Internal ALB ENI, App EC2s, Redis, Monitoring |
| `sub-app-b` | AZ-b | `10.0.21.0/24` | **No** | Internal ALB ENI, App EC2s, RabbitMQ |
| `sub-db-a` | AZ-a | `10.0.30.0/24` | **No** | `pg-1` (Primary), `etcd-1`, `db-router-1` |
| `sub-db-b` | AZ-b | `10.0.31.0/24` | **No** | `pg-2` (Sync Standby), `etcd-2` |
| `sub-db-c` | AZ-c | `10.0.32.0/24` | **No** | `etcd-3` (Quorum tie-breaker) + optional `pg-3` |

- **Why:** Separate tiers into separate CIDR ranges (`10.0.0.x` public, `10.0.10.x` web, `10.0.20.x` app, `10.0.30.x` database) across multiple Availability Zones so:
  1. No web, app, or database EC2 server EVER receives a public IP.
  2. Losing an entire AWS data center (1 AZ) does not take down your website or your database!

### Step 1.3 — Create & Attach the Internet Gateway (IGW)
1. Go to **VPC → Internet gateways → Create internet gateway** → Name: `cloudmart-igw`.
2. Select it → **Actions → Attach to VPC** → pick `cloudmart-vpc`.
- **Why:** Allows external customers on the internet to reach ONLY your **Public ALB** (and allows your NAT Gateway to reach the internet).

### Step 1.4 — Create NAT Gateway(s) in Public Subnet(s)
1. Go to **VPC → NAT gateways → Create NAT gateway**.
2. Name: `cloudmart-nat-a`
3. Subnet: **`sub-public-a`** (MUST be a Public Subnet!)
4. Connectivity type: **Public** → click **Allocate Elastic IP** → Create.
   *(In full production, create a second NAT Gateway `cloudmart-nat-b` in `sub-public-b` for AZ-independent outbound internet. For Demo Mode, 1 NAT Gateway saves ~\$33/month.)*
- **Why:** Your private EC2 instances have no public IP, so they cannot directly download Ubuntu security patches (`apt`), Python/Node packages, or talk to AWS SSM / SES APIs. The NAT Gateway lets private servers initiate **outbound-only** internet connections while blocking 100% of unsolicited **inbound** internet traffic.

### Step 1.5 — Configure Route Tables
Go to **VPC → Route tables**:

1. **Public Route Table (`rt-public`):**
   - Create route table in `cloudmart-vpc`.
   - **Routes → Edit routes → Add route:** Destination `0.0.0.0/0` → Target: **Internet Gateway (`cloudmart-igw`)**.
   - **Subnet associations:** Associate `sub-public-a` and `sub-public-b`.
2. **Private Route Table (`rt-private`):** *(or one per AZ if using 2+ NAT GWs)*
   - Create route table in `cloudmart-vpc`.
   - **Routes → Edit routes → Add route:** Destination `0.0.0.0/0` → Target: **NAT Gateway (`cloudmart-nat-a`)**.
   - **Subnet associations:** Associate `sub-web-a`, `sub-web-b`, `sub-app-a`, `sub-app-b`, `sub-db-a`, `sub-db-b`, `sub-db-c`.
- **Why:** A subnet is "public" ONLY because its route table sends `0.0.0.0/0` to an Internet Gateway; it is "private" because its route table sends `0.0.0.0/0` to a NAT Gateway.

### Step 1.6 — Create a FREE Amazon S3 Gateway VPC Endpoint
1. Go to **VPC → Endpoints → Create endpoint**.
2. Name: `cloudmart-s3-endpoint`
3. Service category: **AWS services** → search **`s3`** → choose **`com.amazonaws.<region>.s3`** with Type = **Gateway** (FREE!).
4. VPC: `cloudmart-vpc` → check **`rt-private`** → Create.
- **Why:** PostgreSQL `pgBackRest` continuously ships WAL archive files and database backups to S3. Without this free Gateway Endpoint, every GB of database backup flows through your NAT Gateway and costs `\$0.045/GB`. With the S3 Gateway Endpoint, backups travel privately inside the AWS backbone for **\$0**!

**Phase 1 Verification:** Confirm `rt-private` now shows 3 routes: `10.0.0.0/16 -> local`, `pl-xxxxx (S3) -> vpce-xxxx`, and `0.0.0.0/0 -> nat-xxxx`.

---

## PHASE 2: S3 Backup Bucket, IAM Roles & Security Groups (Zero-Trust Security)

### Step 2.1 — Create the Encrypted S3 Bucket for PostgreSQL Backups
1. Go to **S3 → Create bucket**.
2. Bucket name: **`ecommerce-pg-backups-<YOUR_AWS_ACCOUNT_ID>`** (must be globally unique).
3. **Block all public access:** Keep **CHECKED** (ON).
4. **Bucket Versioning:** Enable (protects backups from accidental overwrite).
5. **Default encryption:** SSE-S3 (AES-256) or AWS KMS.
6. After creation, add a **Lifecycle Rule** to delete non-current backup versions after 30 days.
- **Why:** Database replication is **NOT** a backup (if someone runs `DROP TABLE`, replication copies the drop to replicas in milliseconds!). Off-instance S3 backups via `pgBackRest` enable Point-In-Time Recovery (PITR) to any second before an outage or mistake.

### Step 2.2 — Create Two Least-Privilege IAM Roles (No Static AWS Keys!)
Go to **IAM → Roles → Create role → AWS service → EC2**. Using [iam-least-privilege-policies.json](file:///d:/MY%20PROJECTS/3-tier-application/infrastructure/security-groups/iam-least-privilege-policies.json):

1. **Role 1: `CloudMartWebAndAppRole`**
   - Attach Managed Policies: `AmazonSSMManagedInstanceCore`, `CloudWatchAgentServerPolicy`.
   - Add Inline Policy: Allow `ssm:GetParameter`, `ssm:GetParametersByPath`, `secretsmanager:GetSecretValue` scoped ONLY to `cloudmart/*`.
   - *Attach this role to:* Web EC2s, App EC2s, Redis, RabbitMQ, DB Router, etcd, Monitoring EC2.
2. **Role 2: `CloudMartPostgresBackupRole`**
   - Attach Managed Policies: `AmazonSSMManagedInstanceCore`, `CloudWatchAgentServerPolicy`.
   - Add Inline Policy: Allow `s3:ListBucket`/`GetBucketLocation` on `ecommerce-pg-backups-<ACCOUNT_ID>` and `s3:GetObject`/`PutObject`/`DeleteObject` ONLY on `ecommerce-pg-backups-<ACCOUNT_ID>/pgbackrest/ecommerce/*`.
   - *Attach this role to:* `pg-1`, `pg-2`, `pg-3`.
- **Why:**
  - `AmazonSSMManagedInstanceCore` lets you open a terminal into ANY private EC2 right from the AWS Console or AWS CLI (`aws ssm start-session`) with **zero open SSH port 22** and **zero bastion host**!
  - Separating the Postgres Backup role ensures a compromised web/app server can **never** touch or delete your PostgreSQL S3 backups.

### Step 2.3 — Create Security Groups (Strict SG-to-SG Micro-Segmentation)
Go to **VPC → Security Groups → Create security group** in `cloudmart-vpc`.
First create all 10 empty Security Groups, then add their **Inbound Rules** referencing **Security Group IDs** (never `0.0.0.0/0` internally!):

| Security Group Name | Inbound Rules (Protocol / Port / Source) | Why This Exact Rule Exists |
| :--- | :--- | :--- |
| `sg-public-alb` | TCP `80`, `443` from `0.0.0.0/0` | Only entry point from the public internet |
| `sg-web-tier` | TCP `80` from `sg-public-alb`<br>TCP `9100` from `sg-monitoring` | Web EC2 accepts HTTP ONLY from Public ALB + Prometheus Node Exporter |
| `sg-internal-alb` | TCP `80` from `sg-web-tier`<br>TCP `80` from `sg-app-tier` | Private API routing layer reachable ONLY by Web BFF & inter-service HTTP calls |
| `sg-app-tier` | TCP `8001–8008` from `sg-internal-alb`<br>TCP `8001–8008`, `9100` from `sg-monitoring` | FastAPI microservices accept traffic ONLY from Internal ALB + Prometheus `/metrics` |
| `sg-redis` | TCP `6379` from `sg-app-tier`<br>TCP `9121`, `9100` from `sg-monitoring` | Redis cache reachable ONLY by FastAPI services (`product-service`) |
| `sg-rabbitmq` | TCP `5672` from `sg-app-tier`<br>TCP `15692`, `9100` from `sg-monitoring` | RabbitMQ AMQP reachable ONLY by microservices; management UI never public |
| `sg-db-router` | TCP `6432`, `6433` from `sg-app-tier`<br>TCP `8404`, `9127`, `9100` from `sg-monitoring` | App services connect ONLY via PgBouncer pools (`6432` RW, `6433` RO), never directly to PG |
| `sg-postgres` | TCP `5432`, `8008` from `sg-db-router`<br>TCP `5432`, `8008` from `sg-postgres` (self)<br>TCP `9187`, `8008`, `9100` from `sg-monitoring` | Allows HAProxy health checks (`:8008` Patroni API), DB traffic (`:5432`), and PG streaming replication between `pg-1`/`pg-2`/`pg-3` |
| `sg-etcd` | TCP `2380` from `sg-etcd` (self)<br>TCP `2379` from `sg-postgres`<br>TCP `2379`, `9100` from `sg-monitoring` | Peer Raft consensus (`:2380`) between etcd nodes + leader-lock API (`:2379`) ONLY from Patroni on PG nodes |
| `sg-monitoring` | *(No inbound rules needed!)* | Access Grafana (`:3001`) & Prometheus (`:9090`) safely via AWS SSM Port Forwarding |

*(Note: Keep default Outbound `All traffic -> 0.0.0.0/0` during setup so `apt` / SSM / internal calls work smoothly, then tighten outbound rules per [02-aws-networking-and-topology.md](file:///d:/MY%20PROJECTS/3-tier-application/docs/architecture/02-aws-networking-and-topology.md) once verified.)*

### Step 2.4 — Create Route 53 Private Hosted Zone (`internal.local`)
1. Go to **Route 53 → Hosted zones → Create hosted zone**.
2. Domain name: **`internal.local`**
3. Type: **Private hosted zone** → associate with `cloudmart-vpc` in your region.
- **Why:** Instead of hardcoding private IP addresses (`10.0.30.14`) inside 8 `.env` files (which break if an EC2 instance is replaced), every service connects to clean private DNS names like `pgbouncer.internal.local`, `redis.internal.local`, `rabbitmq.internal.local`, and `internal-ecommerce-alb.internal.local`!

---

## PHASE 3: Launch EC2 Instances (Ubuntu 24.04 LTS — All in Private Subnets!)

Go to **EC2 → Instances → Launch instances**. For **EVERY** instance below:
- **AMI:** Ubuntu Server **24.04 LTS** (64-bit x86)
- **Auto-assign public IP:** **Disable** (ALL instances are private!)
- **Key pair:** Optional (proceed without key pair or create one for backup — we will connect via **SSM Session Manager**!)
- **Metadata:** Require IMDSv2 (**Metadata accessible: Enabled**, **IMDSv2: Required**).

Launch the following **17 dedicated EC2 instances** — notice how **all 8 microservices each get their own isolated EC2 instance**, spread evenly across `sub-app-a` (AZ-a) and `sub-app-b` (AZ-b) so a single service crash or reboot never affects the other 7 services:

| Name Tag | Tier / Role | Type | Subnet (AZ) | Security Group(s) | IAM Role | Root EBS (`gp3`) |
| :--- | :--- | :---: | :---: | :--- | :--- | :---: |
| `web-1` | Tier 1 — Web (Next.js + Nginx) | `t3.small` | `sub-web-a` | `sg-web-tier` | `CloudMartWebAndAppRole` | 15 GB |
| `web-2` | Tier 1 — Web (Next.js + Nginx) | `t3.small` | `sub-web-b` | `sg-web-tier` | `CloudMartWebAndAppRole` | 15 GB |
| `auth-ec2` | Tier 2 — Auth Microservice (`:8001`) | `t3.micro` | `sub-app-a` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `user-ec2` | Tier 2 — User Microservice (`:8002`) | `t3.micro` | `sub-app-b` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `product-ec2` | Tier 2 — Product Microservice (`:8003`) | `t3.micro` | `sub-app-a` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `cart-ec2` | Tier 2 — Cart Microservice (`:8004`) | `t3.micro` | `sub-app-b` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `order-ec2` | Tier 2 — Order Microservice (`:8005`) | `t3.micro` | `sub-app-a` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `inventory-ec2` | Tier 2 — Inventory Microservice (`:8006`) | `t3.micro` | `sub-app-b` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `payment-ec2` | Tier 2 — Payment Microservice (`:8007`) | `t3.micro` | `sub-app-a` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `notification-ec2` | Tier 2 — Notification Microservice (`:8008`) | `t3.micro` | `sub-app-b` | `sg-app-tier` | `CloudMartWebAndAppRole` | 10 GB |
| `redis-1` | Tier 2 — Dedicated Redis 7 Cache (`:6379`) | `t3.micro` | `sub-app-a` | `sg-redis` | `CloudMartWebAndAppRole` | 10 GB |
| `rabbitmq-1` | Tier 2 — Dedicated RabbitMQ Broker (`:5672`) | `t3.micro` | `sub-app-b` | `sg-rabbitmq` | `CloudMartWebAndAppRole` | 10 GB |
| `db-router-1` | Tier 3 — HAProxy + PgBouncer (`:6432`/`:6433`) | `t3.micro` | `sub-db-a` | `sg-db-router` | `CloudMartWebAndAppRole` | 10 GB |
| `pg-1` | Tier 3 — PostgreSQL 16 Primary + Patroni + etcd-1 | `t3.small` | `sub-db-a` | `sg-postgres`, `sg-etcd` | `CloudMartPostgresBackupRole` | 20 GB |
| `pg-2` | Tier 3 — PostgreSQL 16 Standby + Patroni + etcd-2 | `t3.small` | `sub-db-b` | `sg-postgres`, `sg-etcd` | `CloudMartPostgresBackupRole` | 20 GB |
| `etcd-3` *(or `pg-3`)* | Tier 3 — etcd-3 Quorum Tie-Breaker *(+ optional PG Replica 2)* | `t3.micro` | `sub-db-c` | `sg-etcd` *(+ `sg-postgres` if PG replica)* | `CloudMartPostgresBackupRole` | 12 GB |
| `monitoring-1` | Observability — Prometheus + Grafana + Alertmanager | `t3.small` | `sub-app-a` | `sg-monitoring` | `CloudMartWebAndAppRole` | 20 GB |

- **Why 8 Separate EC2 Instances for the 8 Microservices?**
  1. **True Fault Isolation:** A memory spike or crash in `product-service` or `notification-service` cannot impact `payment-service` or `auth-service`.
  2. **Independent Scaling:** You can convert any single microservice EC2 (e.g., `product-ec2` during a flash sale) into its own Auto Scaling Group (`asg-product-service`) without scaling `notification-service` or `user-service`.
  3. **Strict Secret Isolation:** The RS256 JWT private signing key (`jwt_private.pem`) exists **physically ONLY on `auth-ec2`** — none of the other 7 servers even have access to it!

### Step 3.1 — Add Private DNS Records in Route 53 (`internal.local`)
Note down each instance's **Private IPv4 address** from the EC2 console, then go to **Route 53 → `internal.local` → Create record (Simple A records)**:
- `pg1.internal.local` → `<pg-1 private IP>`
- `pg2.internal.local` → `<pg-2 private IP>`
- `etcd1.internal.local` → `<pg-1 / etcd-1 private IP>`
- `etcd2.internal.local` → `<pg-2 / etcd-2 private IP>`
- `etcd3.internal.local` → `<etcd-3 private IP>`
- `pgbouncer.internal.local` → `<db-router-1 private IP>`
- `redis.internal.local` → `<redis-1 private IP>`
- `rabbitmq.internal.local` → `<rabbitmq-1 private IP>`
- *(Optional direct service DNS records for monitoring/debugging: `auth.internal.local` → `<auth-ec2 IP>`, `user.internal.local` → `<user-ec2 IP>`, `product.internal.local` → `<product-ec2 IP>`, `cart.internal.local` → `<cart-ec2 IP>`, `order.internal.local` → `<order-ec2 IP>`, `inventory.internal.local` → `<inventory-ec2 IP>`, `payment.internal.local` → `<payment-ec2 IP>`, `notification.internal.local` → `<notification-ec2 IP>`.)*

### Step 3.2 — Test SSM Access & Clone Your Repo on Each Server
Select any EC2 instance → click **Connect → Session Manager → Connect** (opens a root-capable shell directly in your browser without SSH!).
Run this quick prep on every instance:
```bash
sudo apt-get update && sudo apt-get install -y git curl
sudo git clone <YOUR_GITHUB_REPO_URL> /opt/ecommerce-src
cd /opt/ecommerce-src
sudo ./scripts/deployment/harden-ubuntu-ec2.sh
```
- **Why:** `harden-ubuntu-ec2.sh` disables unnecessary services, locks SSH, sets kernel network hardening, configures log rotation, and installs automatic security updates cleanly on Ubuntu 24.04.

---

## PHASE 4: Tier 3 — Deploy 3-Node `etcd` Consensus Quorum

**Servers:** `etcd-1` (AZ-a), `etcd-2` (AZ-b), `etcd-3` (AZ-c)

- **Why we deploy `etcd` FIRST:** Patroni cannot start PostgreSQL in High-Availability mode without a Distributed Configuration Store (DCS). Three `etcd` members across 3 AZs form a **Raft majority quorum (`2 of 3`)**: if 1 AZ fails, the remaining 2 nodes still elect a leader and prevent **split-brain** (two primaries writing conflicting data at the same time!).

### Step 4.1 — Install `etcd` 3.5.x Binary on All 3 etcd Nodes
```bash
ETCD_VER=v3.5.17
curl -L "https://github.com/etcd-io/etcd/releases/download/${ETCD_VER}/etcd-${ETCD_VER}-linux-amd64.tar.gz" -o /tmp/etcd.tar.gz
tar -xzf /tmp/etcd.tar.gz -C /tmp
sudo mv /tmp/etcd-${ETCD_VER}-linux-amd64/etcd /tmp/etcd-${ETCD_VER}-linux-amd64/etcdctl /usr/local/bin/
sudo useradd --system --home /var/lib/etcd --shell /usr/sbin/nologin etcd
sudo mkdir -p /etc/etcd /var/lib/etcd/default
sudo chown -R etcd:etcd /etc/etcd /var/lib/etcd
```

### Step 4.2 — Configure & Start `etcd` on Each Node
Copy `/opt/ecommerce-src/deployment/etcd/etcd.conf.yml.template` to `/etc/etcd/etcd.conf.yml` and replace placeholders (`__ETCD_NAME__` = `etcd-1`/`etcd-2`/`etcd-3`, `__NODE_IP__`, `__ETCD1_IP__`, `__ETCD2_IP__`, `__ETCD3_IP__`):
```bash
sudo cp /opt/ecommerce-src/deployment/etcd/etcd.conf.yml.template /etc/etcd/etcd.conf.yml
sudo nano /etc/etcd/etcd.conf.yml   # Replace placeholders with private IPs
sudo chown etcd:etcd /etc/etcd/etcd.conf.yml
sudo cp /opt/ecommerce-src/deployment/etcd/etcd.service /etc/systemd/system/etcd.service
sudo systemctl daemon-reload
sudo systemctl enable --now etcd.service
```

**Phase 4 Verification:** Run on `etcd-1`:
```bash
etcdctl --endpoints=http://<ETCD1_IP>:2379,http://<ETCD2_IP>:2379,http://<ETCD3_IP>:2379 endpoint status --write-out=table
```
You MUST see all 3 nodes listed, with **1 `IS LEADER = true`** and **2 `false`**. Do not continue until all 3 are healthy!

---

## PHASE 5: Tier 3 — Deploy Self-Managed PostgreSQL 16 + Patroni + pgBackRest to S3

**Servers:** `pg-1` (AZ-a), `pg-2` (AZ-b) *(and `pg-3` in AZ-c if provisioned)*

- **Why:**
  - **PostgreSQL 16** runs natively on EC2 (meeting the no-RDS constraint).
  - **Patroni** automates leader election, streaming replication, `pg_rewind` (rejoining a crashed primary safely without rebuilding from scratch), and exposes a REST health API on port `:8008` so HAProxy always knows who the current primary is.
  - **pgBackRest** continuously archives WAL logs and runs full/incremental backups directly to your encrypted S3 bucket via the free S3 Gateway Endpoint.

### Step 5.1 — Install PostgreSQL 16, Patroni & pgBackRest on All PG Nodes
```bash
cd /opt/ecommerce-src
sudo ./deployment/postgres/install-postgres16-patroni.sh
```
*(This installs PostgreSQL 16 from the official PGDG repo, disables Ubuntu's default `postgresql.service` so Patroni exclusively manages Postgres lifecycle, installs Patroni into `/opt/patroni/.venv`, and installs `pgbackrest`.)*

### Step 5.2 — Configure Patroni & pgBackRest on Each PG Node
```bash
sudo mkdir -p /etc/patroni /etc/pgbackrest
sudo cp /opt/ecommerce-src/deployment/patroni/patroni.yml.template /etc/patroni/patroni.yml
sudo cp /opt/ecommerce-src/infrastructure/backup/pgbackrest.conf.template /etc/pgbackrest/pgbackrest.conf
```
Edit `/etc/patroni/patroni.yml` on each PG node:
- Set unique node name (`pg-1`, `pg-2`, `pg-3`), node private IP, `etcd3` hosts (`<ETCD1_IP>:2379`, `<ETCD2_IP>:2379`, `<ETCD3_IP>:2379`), and strong passwords for `postgres`, `replicator`, and `patroni_api`.
Edit `/etc/pgbackrest/pgbackrest.conf` on each PG node:
- Set `repo1-s3-bucket=ecommerce-pg-backups-<YOUR_ACCOUNT_ID>` and `repo1-s3-region=<YOUR_REGION>` (IAM Role handles auth automatically — zero access keys needed!).

Lock permissions and start Patroni (**start `pg-1` first**, wait 15 seconds for it to become Leader, then start `pg-2` and `pg-3`):
```bash
sudo chown postgres:postgres /etc/patroni/patroni.yml /etc/pgbackrest/pgbackrest.conf
sudo chmod 0600 /etc/patroni/patroni.yml /etc/pgbackrest/pgbackrest.conf
sudo cp /opt/ecommerce-src/deployment/patroni/patroni.service /etc/systemd/system/patroni.service
sudo systemctl daemon-reload
sudo systemctl enable --now patroni.service
```

**Verify Replication Cluster (on `pg-1`):**
```bash
sudo -u postgres /opt/patroni/.venv/bin/patronictl -c /etc/patroni/patroni.yml list
```
Expected: `pg-1` = `Leader (running)`, `pg-2` = `Sync Standby (streaming)` with `Lag in MB = 0`.

### Step 5.3 — Initialize pgBackRest S3 Stanza & Take First Backup (on `pg-1` Leader)
```bash
sudo -u postgres pgbackrest --stanza=ecommerce stanza-create
sudo -u postgres pgbackrest --stanza=ecommerce check
sudo -u postgres /opt/ecommerce-src/scripts/backup/pgbackrest-backup.sh full
```
Confirm in the **AWS S3 Console** that `ecommerce-pg-backups-<ACCOUNT_ID>/pgbackrest/ecommerce/` now contains your encrypted full backup and WAL archives!

### Step 5.4 — Bootstrap All 8 Isolated Databases, 24 Least-Privilege Roles & 136 Electronics Products (on `pg-1` Leader)
```bash
cd /opt/ecommerce-src
sudo -u postgres APPLY_SCHEMAS=true APPLY_SEEDS=true ./database/scripts/bootstrap-databases.sh
```
*(This script prints/stores the generated least-privilege passwords for `<svc>_rw` and `<svc>_ro` across all 8 databases, creates all schemas, seeds 10 categories + 136 products + 136 inventory records, and configures `pgbouncer_auth`.)*

Seed the Argon2id Admin & Customer accounts and verify zero cross-database access:
```bash
SEED_ADMIN_PASSWORD='<ChooseStrongAdminPass!>' \
SEED_CUSTOMER_PASSWORD='<ChooseStrongCustPass!>' \
AUTH_DB_URL='postgresql://auth_rw:<AUTH_RW_PASS>@127.0.0.1:5432/auth_db' \
USER_DB_URL='postgresql://user_rw:<USER_RW_PASS>@127.0.0.1:5432/user_db' \
python3 /opt/ecommerce-src/database/seed/seed_users.py

./database/scripts/verify-rbac.sh
```
- **Why:** Each microservice gets its own isolated database (`auth_db`, `user_db`, `product_db`, `cart_db`, `order_db`, `inventory_db`, `payment_db`, `notification_db`) and its own least-privilege `_rw`/`_ro` PostgreSQL roles — no application ever connects as `postgres` superuser!

---

## PHASE 6: Tier 3 — Deploy HAProxy (Read/Write Routing) + PgBouncer (Connection Pooling)

**Server:** `db-router-1` (in `sub-db-a`)

- **Why BOTH HAProxy and PgBouncer?**
  - **HAProxy** polls Patroni's REST API (`:8008/primary` and `:8008/replica`) every 2 seconds. Port `5000` ALWAYS points to whoever is currently Primary; Port `5001` load-balances eligible read-only queries across Replicas. When a failover happens, HAProxy reroutes traffic automatically within seconds — **zero app config changes!**
  - **PgBouncer** sits in front of HAProxy (`:6432` Primary RW pool, `:6433` Replica RO pool) in **transaction pooling mode** so hundreds of FastAPI worker connections multiplex onto a small, safe number of PostgreSQL backend processes (preventing Postgres `max_connections` exhaustion).

### Step 6.1 — Install & Configure HAProxy
```bash
sudo apt-get update && sudo apt-get install -y haproxy pgbouncer postgresql-client
sudo cp /opt/ecommerce-src/deployment/haproxy/haproxy.cfg /etc/haproxy/haproxy.cfg
sudo nano /etc/haproxy/haproxy.cfg   # Replace __PG1_IP__, __PG2_IP__ (and __PG3_IP__ or comment pg3 if 2 PG nodes)
sudo haproxy -c -f /etc/haproxy/haproxy.cfg
sudo systemctl enable --now haproxy.service
```

### Step 6.2 — Configure Dual PgBouncer Pools (`:6432` RW & `:6433` RO)
```bash
sudo cp /opt/ecommerce-src/deployment/pgbouncer/pgbouncer-rw.ini /etc/pgbouncer/
sudo cp /opt/ecommerce-src/deployment/pgbouncer/pgbouncer-ro.ini /etc/pgbouncer/
```
Create `/etc/pgbouncer/userlist.txt` containing the SCRAM-SHA-256 hash of `pgbouncer_auth` (fetched from `pg-1` via `SELECT rolname, rolpassword FROM pg_authid WHERE rolname='pgbouncer_auth';`):
```bash
sudo nano /etc/pgbouncer/userlist.txt
sudo chown postgres:postgres /etc/pgbouncer/userlist.txt
sudo chmod 0600 /etc/pgbouncer/userlist.txt
sudo cp /opt/ecommerce-src/deployment/pgbouncer/pgbouncer-rw.service /etc/systemd/system/
sudo cp /opt/ecommerce-src/deployment/pgbouncer/pgbouncer-ro.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pgbouncer-rw.service pgbouncer-ro.service
```

**Phase 6 Verification:** From `db-router-1`:
```bash
PGPASSWORD='<PRODUCT_RW_PASS>' psql -h 127.0.0.1 -p 6432 -U product_rw -d product_db -c "SELECT pg_is_in_recovery();"
# Must return: f  (Primary Write Pool!)
PGPASSWORD='<PRODUCT_RO_PASS>' psql -h 127.0.0.1 -p 6433 -U product_ro -d product_db -c "SELECT pg_is_in_recovery();"
# Must return: t  (Replica Read Pool!)
```

---

## PHASE 7: Tier 2 Supporting Services — Redis Cache & RabbitMQ Queue

### Step 7.1 — Install & Harden Redis 7 (on dedicated `redis-1`)
- **Why:** Caches hot read-heavy product catalog, product detail, featured items, and category queries (`cache-aside` with O(1) versioned invalidation), cutting PostgreSQL read load dramatically while never caching sensitive auth/payment data.
```bash
sudo apt-get update && sudo apt-get install -y redis-server
sudo cp /opt/ecommerce-src/deployment/redis/redis.conf /etc/redis/redis.conf
sudo nano /etc/redis/redis.conf   # Set __REDIS_PRIVATE_IP__ and strong __REDIS_PASSWORD__
sudo chown redis:redis /etc/redis/redis.conf && sudo chmod 0640 /etc/redis/redis.conf
sudo systemctl enable --now redis-server
# Verify:
redis-cli -h <REDIS_PRIVATE_IP> -a '<REDIS_PASSWORD>' PING   # Expected: PONG
```

### Step 7.2 — Install & Configure RabbitMQ (on dedicated `rabbitmq-1`)
- **Why:** Decouples slow or retryable async workflows (order confirmation emails, payment receipt notifications, low-stock alerts) from the synchronous HTTP checkout response, with durable queues, publisher confirms, retries, and Dead-Letter Queues (DLQs).
```bash
sudo apt-get update && sudo apt-get install -y rabbitmq-server
sudo rabbitmq-plugins enable rabbitmq_prometheus rabbitmq_management
sudo rabbitmqctl add_vhost /ecommerce
sudo rabbitmqctl add_user ecommerce_app '<STRONG_RABBITMQ_PASS>'
sudo rabbitmqctl set_permissions -p /ecommerce ecommerce_app ".*" ".*" ".*"
sudo rabbitmqctl delete_user guest || true
sudo cp /opt/ecommerce-src/deployment/rabbitmq/rabbitmq.conf /etc/rabbitmq/rabbitmq.conf
sudo cp /opt/ecommerce-src/deployment/rabbitmq/definitions.json /etc/rabbitmq/definitions.json
sudo systemctl restart rabbitmq-server
# Verify:
sudo rabbitmqctl list_queues -p /ecommerce
```

---

## PHASE 8: Tier 2 — Deploy All 8 Independent FastAPI Microservices (8 Dedicated EC2s)

**Servers:** `auth-ec2`, `user-ec2`, `product-ec2`, `cart-ec2`, `order-ec2`, `inventory-ec2`, `payment-ec2`, `notification-ec2` (one EC2 per microservice!).

### Step 8.1 — Generate Asymmetric RS256 JWT Keypair (ONCE on `auth-ec2`!)
Run **ONLY on `auth-ec2`**:
```bash
sudo /opt/ecommerce-src/scripts/deployment/generate-jwt-keys.sh /etc/ecommerce/keys
```
- **Why RS256 (Asymmetric) instead of HS256 (Shared Secret)?**
  - ONLY **`auth-ec2`** holds **`jwt_private.pem`** (to sign tokens, `chmod 0640 root:ecommerce-auth`).
  - The other 7 microservice EC2s (`user-ec2` through `notification-ec2`) receive ONLY **`jwt_public.pem`** (to verify tokens locally in microseconds with zero network call to `auth-service`!). Even if another microservice EC2 is compromised, an attacker **cannot forge JWT tokens**.
- Copy `/etc/ecommerce/keys/jwt_public.pem` from `auth-ec2` (e.g., via AWS SSM Parameter Store `/cloudmart/jwt_public_pem` or copy-paste over SSM Session Manager) to `/etc/ecommerce/keys/jwt_public.pem` (`chmod 0644`) on all other 7 microservice EC2 instances.

### Step 8.2 — Deploy Each Microservice on Its Dedicated EC2 Instance
Connect to each dedicated EC2 via **SSM Session Manager** and run its exact single deployment command:

| Dedicated EC2 Server | Exact Deployment Command to Run (`cd /opt/ecommerce-src`) | Port | Systemd Unit Created |
| :--- | :--- | :---: | :--- |
| `auth-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh auth-service 8001 /opt/ecommerce-src` | `8001` | `ecommerce-auth.service` |
| `user-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh user-service 8002 /opt/ecommerce-src` | `8002` | `ecommerce-user.service` |
| `product-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh product-service 8003 /opt/ecommerce-src` | `8003` | `ecommerce-product.service` |
| `cart-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh cart-service 8004 /opt/ecommerce-src` | `8004` | `ecommerce-cart.service` |
| `order-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh order-service 8005 /opt/ecommerce-src` | `8005` | `ecommerce-order.service` |
| `inventory-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh inventory-service 8006 /opt/ecommerce-src` | `8006` | `ecommerce-inventory.service` |
| `payment-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh payment-service 8007 /opt/ecommerce-src` | `8007` | `ecommerce-payment.service` |
| `notification-ec2` | `sudo ./scripts/deployment/deploy-microservice.sh notification-service 8008 /opt/ecommerce-src` | `8008` | `ecommerce-notification.service` |

### Step 8.3 — Configure Each Server's `/etc/ecommerce/<service>.env` & Verify
On each of the 8 EC2s, edit its single `/etc/ecommerce/<service>.env` (`chmod 0640`, owned by `root:ecommerce-<svc>`) to point to your private DNS endpoints:
- `DATABASE_URL=postgresql+psycopg://<svc>_rw:<PASS>@pgbouncer.internal.local:6432/<svc>_db`
- `DATABASE_READ_URL=postgresql+psycopg://<svc>_ro:<PASS>@pgbouncer.internal.local:6433/<svc>_db` *(used for eligible read-only queries like `product-service` catalog reads; checkout/inventory/payment always use `DATABASE_URL` primary!)*
- `REDIS_URL=redis://:<REDIS_PASS>@redis.internal.local:6379/0` *(on `product-ec2`)*
- `RABBITMQ_URL=amqp://ecommerce_app:<RMQ_PASS>@rabbitmq.internal.local:5672/%2Fecommerce` *(on `auth-ec2`, `order-ec2`, `inventory-ec2`, `payment-ec2`, `notification-ec2`)*
- Inter-service URLs (on `order-ec2`, `cart-ec2`, etc.) pointing to `http://internal-ecommerce-alb.internal.local` (created next in Phase 9!).

Restart that server's service and confirm `/health/ready` returns HTTP `200`:
```bash
# Example on product-ec2 (replace unit name & port on each of the 8 EC2s):
sudo systemctl restart ecommerce-product.service
sudo systemctl status ecommerce-product.service --no-pager
curl -fsS http://127.0.0.1:8003/health/ready && echo ""
```

---

## PHASE 9: Internal API Routing Layer (Internal ALB + Optional AWS API Gateway Explained)

### Step 9.1 — Create 8 Target Groups (1 Per Dedicated Microservice EC2)
Go to **EC2 → Target Groups → Create target group** (repeat 8 times):
- Target type: **Instances**, Protocol: **HTTP**, VPC: `cloudmart-vpc`, Health check path: **`/health/ready`**, Interval: `15s`, Healthy threshold: `2`, Unhealthy threshold: `3`.

| Target Group | Port | Registered Dedicated EC2 Instance |
| :--- | :---: | :--- |
| `tg-auth-service` | `8001` | `auth-ec2` |
| `tg-user-service` | `8002` | `user-ec2` |
| `tg-product-service` | `8003` | `product-ec2` |
| `tg-cart-service` | `8004` | `cart-ec2` |
| `tg-order-service` | `8005` | `order-ec2` |
| `tg-inventory-service` | `8006` | `inventory-ec2` |
| `tg-payment-service` | `8007` | `payment-ec2` |
| `tg-notification-service` | `8008` | `notification-ec2` |

### Step 9.2 — Create the Internal Application Load Balancer (`ecommerce-internal-alb`)
1. Go to **EC2 → Load Balancers → Create load balancer → Application Load Balancer**.
2. Name: `ecommerce-internal-alb`
3. Scheme: **`Internal`** (CRITICAL — never Internet-facing!)
4. VPC: `cloudmart-vpc` → Subnets: **`sub-app-a`** and **`sub-app-b`**.
5. Security Group: **`sg-internal-alb`**.
6. Listener: **HTTP :80** → Default action: **Return fixed response `404`**.
7. After creation, open Listener `:80` → **Manage rules → Add rules**:
   - Priority `10`: Path `/api/auth/*` → Forward to `tg-auth-service`
   - Priority `20`: Path `/api/users/*` → Forward to `tg-user-service`
   - Priority `30`: Path `/api/products/*` → Forward to `tg-product-service`
   - Priority `40`: Path `/api/cart/*` → Forward to `tg-cart-service`
   - Priority `50`: Path `/api/orders/*` → Forward to `tg-order-service`
   - Priority `60`: Path `/api/inventory/*` → Forward to `tg-inventory-service`
   - Priority `70`: Path `/api/payments/*` → Forward to `tg-payment-service`
   - Priority `80`: Path `/api/notifications/*` → Forward to `tg-notification-service`
8. In **Route 53 → `internal.local`**, create an **A (Alias)** record:
   - **`internal-ecommerce-alb.internal.local`** → Alias to `ecommerce-internal-alb`.

- **Why This Design (and Where Amazon API Gateway Fits):**
  - **What acts as your API Gateway right now?** Two layers work together cleanly:
    1. **Next.js BFF Layer (`/api/auth/*` & `/api/bff/[...path]`)** on the Web Tier acts as the **Edge API Gateway** (validates sessions, stores JWTs in `HttpOnly` cookies so browser JS never sees tokens, refreshes expired access tokens transparently).
    2. **Internal ALB (`ecommerce-internal-alb`)** acts as the **Private Service Routing Gateway** dispatching `/api/<service>/*` to the healthy microservice target groups.
  - **Optional — Adding Managed Amazon API Gateway (HTTP API + VPC Link):** If you ALSO want to showcase AWS's managed **API Gateway** service (for example, to expose a public REST/mobile API endpoint with AWS-managed throttling, rate limits, and JWT authorizer):
    1. Go to **API Gateway → VPC Links → Create VPC Link (for HTTP APIs)** in `sub-app-a` & `sub-app-b` with `sg-web-tier`.
    2. Create an **HTTP API** → Add a single route `ANY /api/{proxy+}` → Integration target: **Private resource → Application Load Balancer (`ecommerce-internal-alb`, Listener `:80`)** using your VPC Link.
    3. Configure throttling (e.g., 100 req/s burst 200) and optionally attach a JWT Authorizer.
    *(Note: Your Next.js frontend works out-of-the-box talking directly to `ecommerce-internal-alb` with zero extra latency/cost, and adding API Gateway + VPC Link on top is a 5-minute optional showcase if an interviewer asks for AWS API Gateway specifically!)*

**Phase 9 Verification:** Confirm all 8 Target Groups show **Healthy** targets in the EC2 Console!

---

## PHASE 10: Tier 1 — Deploy Next.js + Nginx Web Tier (`web-1` & `web-2`)

**Servers:** `web-1` (AZ-a) and `web-2` (AZ-b)

- **Why Nginx in front of Next.js?** Nginx handles high-concurrency HTTP keep-alives, gzip compression, security headers (`X-Frame-Options`, `CSP`, `X-Content-Type-Options`), rate limiting, and fast `/healthz` responses, while proxying app requests to Next.js on `127.0.0.1:3000`.

### Step 10.1 — Install Node.js 22, Build Next.js & Configure Nginx on Both `web-1` and `web-2`
```bash
cd /opt/ecommerce-src
sudo ./deployment/web/install-web-tier.sh /opt/ecommerce-src
```
Edit `/etc/ecommerce/frontend.env` on both `web-1` and `web-2`:
```bash
NODE_ENV=production
PORT=3000
INTERNAL_API_BASE_URL=http://internal-ecommerce-alb.internal.local
AUTH_SERVICE_URL=http://internal-ecommerce-alb.internal.local
USER_SERVICE_URL=http://internal-ecommerce-alb.internal.local
PRODUCT_SERVICE_URL=http://internal-ecommerce-alb.internal.local
CART_SERVICE_URL=http://internal-ecommerce-alb.internal.local
ORDER_SERVICE_URL=http://internal-ecommerce-alb.internal.local
INVENTORY_SERVICE_URL=http://internal-ecommerce-alb.internal.local
PAYMENT_SERVICE_URL=http://internal-ecommerce-alb.internal.local
NOTIFICATION_SERVICE_URL=http://internal-ecommerce-alb.internal.local
COOKIE_SECURE=true   # Set false ONLY if testing temporarily over plain HTTP before attaching HTTPS/ACM
```
Restart services and verify locally on `web-1` and `web-2`:
```bash
sudo systemctl restart ecommerce-frontend.service nginx.service
curl -fsS http://127.0.0.1/healthz && echo ""
curl -fsS http://127.0.0.1/api/bff/products/featured | head -c 200 && echo ""
```
If the second command returns your JSON electronics catalog, **Tier 1 → Internal ALB → Tier 2 (`product-service`) → Redis/PgBouncer/HAProxy → Tier 3 (`pg-1`/`pg-2`)** is working end-to-end!

---

## PHASE 11: Public ALB, Route 53 Public DNS, ACM HTTPS & Auto Scaling

### Step 11.1 — Create Web Target Group (`tg-web-tier`)
- **EC2 → Target Groups → Create:** Instances, HTTP `:80`, VPC `cloudmart-vpc`, Health Check `/healthz`, Deregistration delay `30s`.
- Register **`web-1`** and **`web-2`** on port `80`.

### Step 11.2 — Request Free SSL/TLS Certificate in ACM (if you own a domain)
1. Go to **AWS Certificate Manager (ACM) → Request a public certificate** for `shop.yourdomain.com` (DNS validation).
2. Click **Create records in Route 53** to auto-validate within 2 minutes.
- **Why:** Terminates HTTPS (TLS 1.3) at the Public ALB edge so customer logins, cookies, and checkout payloads are encrypted in transit over the public internet.

### Step 11.3 — Create the Public Application Load Balancer (`ecommerce-public-alb`)
1. Go to **EC2 → Load Balancers → Create ALB**.
2. Name: `ecommerce-public-alb`, Scheme: **`Internet-facing`**.
3. VPC: `cloudmart-vpc`, Subnets: **`sub-public-a`** and **`sub-public-b`** (MUST be Public Subnets!).
4. Security Group: **`sg-public-alb`**.
5. Listeners:
   - If you have an ACM cert + domain: **HTTPS `:443`** → Forward to `tg-web-tier`, and **HTTP `:80`** → Redirect `301` to `HTTPS :443`.
   - If testing without a custom domain yet: **HTTP `:80`** → Forward to `tg-web-tier` (and set `COOKIE_SECURE=false` in `/etc/ecommerce/frontend.env` until HTTPS is enabled).
6. In **Route 53 (Public Hosted Zone)**, point `shop.yourdomain.com` (`A Alias`) → `ecommerce-public-alb`.

### Step 11.4 — Configure Auto Scaling Group (`asg-web-tier`)
1. Once `web-1` is tested and healthy, create a Golden AMI: Select `web-1` → **Actions → Image and templates → Create image** (`cloudmart-web-ami-v1`).
2. Create a **Launch Template** (`lt-web-tier`) using `cloudmart-web-ami-v1`, `t3.small`, `sg-web-tier`, and `CloudMartWebAndAppRole`.
3. Create an **Auto Scaling Group** (`asg-web-tier`):
   - Subnets: `sub-web-a` and `sub-web-b`.
   - Attach to existing Load Balancer target group: **`tg-web-tier`**.
   - **Health Checks:** Enable **ELB health checks** (`HealthCheckGracePeriod = 180s`) — *Why:* EC2 checks only know if the VM booted; ELB checks confirm Nginx + Next.js are actually serving `/healthz`!
   - Capacity: **Min `2`, Desired `2`, Max `6`**.
   - Scaling Policy: Target Tracking → **Average CPU Utilization = `60%`** (plus optional ALB Request Count per Target = `500`).
4. *(Never create an Auto Scaling Group for PostgreSQL or etcd — stateful database clusters manage membership via Patroni + etcd, not stateless ASG replacement!)*

---

## PHASE 12: Monitoring & Alerting Server (`monitoring-1`)

**Server:** `monitoring-1` (in `sub-app-a`, `sg-monitoring`)

- **Why:** In production, you never wait for customers to tell you the site is slow or replication lagged. Prometheus scrapes real-time metrics from every tier, Grafana visualizes them on a single glass pane, and Alertmanager emails you via AWS SES/SMTP the moment an outage, failover, queue backlog, or disk-full event starts.

### Step 12.1 — Install Node Exporter on All EC2s + Service Exporters
- On **all EC2s**: install `prometheus-node-exporter` (`:9100`).
- On **`pg-1`/`pg-2`**: install `prometheus-postgres-exporter` (`:9187`) using the read-only `metrics_exporter` role.
- On **Redis host**: install `redis_exporter` (`:9121`).
- *(FastAPI services already expose `/metrics` on `:8001–:8008`, RabbitMQ already exposes `:15692`, and HAProxy already exposes `:8404`!)*

### Step 12.2 — Install Prometheus, Alertmanager & Grafana on `monitoring-1`
Follow [01-monitoring-and-alerting-guide.md](file:///d:/MY%20PROJECTS/3-tier-application/docs/monitoring/01-monitoring-and-alerting-guide.md):
1. Copy `deployment/monitoring/prometheus.yml` and `alerts.yml` to `/etc/prometheus/` (replace target IPs with your private DNS names/IPs).
2. Render `deployment/monitoring/alertmanager.yml.template` to `/etc/alertmanager/alertmanager.yml` with your SMTP / AWS SES credentials.
3. Install Grafana (`port 3001`), add Prometheus (`http://127.0.0.1:9090`) as a data source, and import [grafana-dashboard-ecommerce.json](file:///d:/MY%20PROJECTS/3-tier-application/infrastructure/monitoring/grafana-dashboard-ecommerce.json).

### Step 12.3 — Access Grafana Privately & Securely (Zero Public Port!)
From your local Windows PowerShell (with AWS CLI + Session Manager Plugin installed):
```powershell
aws ssm start-session --target <monitoring-1-instance-id> `
  --document-name AWS-StartPortForwardingSession `
  --parameters '{"portNumber":["3001"],"localPortNumber":["3001"]}'
```
Then open **`http://localhost:3001`** in your browser — encrypted end-to-end over AWS SSM without ever exposing Grafana to the internet!

---

## PHASE 13: Which URL / DNS to Access the Application & Test Everything

Once all 12 phases are complete, **NEVER try to open an EC2 IP address or Internal ALB DNS in your browser** (they are private and unreachable from the internet by design!). Instead, here are the exact URLs and DNS endpoints to access and test every single layer:

### Step 13.1 — Your Public Application URL (Choose Option A or Option B)

| Setup Scenario | Exact URL to Open in Your Browser | Important Configuration Note |
| :--- | :--- | :--- |
| **Option A: With Custom Domain (Route 53 + ACM HTTPS)** *(Recommended)* | **`https://shop.yourdomain.com`** | Route 53 `A (Alias)` record points to `ecommerce-public-alb`. Keep `COOKIE_SECURE=true` in `/etc/ecommerce/frontend.env` on `web-1` & `web-2`. |
| **Option B: Without a Custom Domain Yet (Public ALB DNS)** | **`http://<ecommerce-public-alb-DNS-name>`**<br>*(e.g., `http://ecommerce-public-alb-1234567890.us-east-1.elb.amazonaws.com`)* | Find this DNS name under **EC2 → Load Balancers → `ecommerce-public-alb` → Details → DNS name**. Set `COOKIE_SECURE=false` in `/etc/ecommerce/frontend.env` on `web-1` & `web-2` (then restart `ecommerce-frontend`) until HTTPS/ACM is enabled, otherwise browsers will refuse to store `Secure` auth cookies over plain HTTP! |

- **Why Traffic Always Enters Through the Public ALB DNS / Route 53 Domain:**
  `Your Browser` → `Route 53` → `Public ALB (HTTPS :443)` → `web-1 / web-2 Nginx (:80) → Next.js (:3000)` → `Internal ALB (:80)` → `8 Dedicated Microservice EC2s (:8001–:8008)` → `Redis / RabbitMQ / PgBouncer → HAProxy → PostgreSQL 16 Primary & Replicas`.

### Step 13.2 — Complete Endpoint & URL Testing Reference

Use this table to verify **every single URL** across Public Web, Internal APIs, Microservice Swagger Docs, and Monitoring:

| What You Want to Test | Exact URL / Command | How You Access It |
| :--- | :--- | :--- |
| **Storefront Home (Amazon-Style UI)** | `https://shop.yourdomain.com/` *(or `http://<PUBLIC_ALB_DNS>/`)* | Direct in Browser |
| **Sign In & Register (3D Glass UI)** | `https://shop.yourdomain.com/login` & `/register` | Direct in Browser |
| **Catalog, Categories & Search** | `https://shop.yourdomain.com/products`, `/categories`, `/search` | Direct in Browser |
| **Cart, Buy Now, Checkout & Orders** | `https://shop.yourdomain.com/cart`, `/checkout`, `/orders`, `/profile` | Direct in Browser (after Sign In) |
| **Admin Dashboard (Products/Inventory/Orders)** | `https://shop.yourdomain.com/admin` | Direct in Browser (Admin account) |
| **Public Web Tier Health Check** | `https://shop.yourdomain.com/healthz` | Direct in Browser / `curl` (returns `200 OK`) |
| **End-to-End BFF → Microservice → DB Test** | `https://shop.yourdomain.com/api/bff/products/featured` | Direct in Browser / `curl` (returns JSON products) |
| **Internal ALB Direct Check** *(Private Only!)* | `curl -fsS http://internal-ecommerce-alb.internal.local/api/products/featured` | Run **inside `web-1` SSM terminal** (MUST fail from your laptop — proves zero public exposure!) |
| **Microservice Swagger UI (`/docs`)** *(Private Only!)* | Forward any service port via SSM, e.g. `product-ec2 :8003`, then open `http://localhost:8003/docs` | AWS SSM Port Forwarding (command below) |
| **Grafana Dashboards** *(Private Only!)* | Forward `monitoring-1 :3001`, then open `http://localhost:3001` | AWS SSM Port Forwarding |
| **Prometheus Targets & Alerts** *(Private Only!)* | Forward `monitoring-1 :9090`, then open `http://localhost:9090/targets` | AWS SSM Port Forwarding |

**Example — Opening a Private Microservice Swagger UI (e.g. `product-ec2`) Safely from Your Laptop:**
```powershell
aws ssm start-session --target <product-ec2-instance-id> `
  --document-name AWS-StartPortForwardingSession `
  --parameters '{"portNumber":["8003"],"localPortNumber":["8003"]}'
# Then open http://localhost:8003/docs in your browser!
```

### Step 13.3 — End-to-End Functional & Chaos Failover Drills

1. **Full Customer Journey (via Public URL):** Browse 136 electronics → Toggle Dark Mode → Register/Sign In → Add to Cart & test **Buy Now** → Checkout → Verify **Order Placed Celebration** animation AND simulate a payment decline to verify **Order Failure + Saga Rollback** animation → Check Order Tracking & Admin Dashboard.
2. **Verify Redis Cache Hits (on `redis-1` via SSM):** Load the Home / Products page twice in your browser, then run `redis-cli -h <REDIS_PRIVATE_IP> -a '<REDIS_PASS>' INFO stats | grep keyspace` — watch `keyspace_hits` climb!
3. **Verify Live Patroni Automatic Failover (Showcase Moment!):**
   - Stop `patroni` on `pg-1` (`sudo systemctl stop patroni`).
   - Within ~10–30 seconds, run `sudo -u postgres /opt/patroni/.venv/bin/patronictl -c /etc/patroni/patroni.yml list` on `pg-2` → **`pg-2` automatically promotes to Leader!**
   - Refresh `https://shop.yourdomain.com` and place an order → **reads and writes keep working seamlessly** because HAProxy detects the new Leader via `:8008/primary`!
   - Start `patroni` back on `pg-1` → Patroni uses `pg_rewind` to cleanly rejoin `pg-1` as a healthy streaming Replica!
4. **Verify Web Tier & Microservice Isolation:**
   - Stop `web-1` → Public ALB shifts 100% of traffic to `web-2` in AZ-b with zero downtime, and `asg-web-tier` automatically launches a replacement in AZ-a.
   - Stop `notification-ec2` → Checkout on `order-ec2` **still succeeds** (events buffer safely in `order_db.outbox_events` and RabbitMQ until `notification-ec2` comes back online!).

---

## PHASE 14: Safe Shutdown Order (Save AWS Money Between Demos!)

When you are finished demonstrating, **stop instances in strict reverse dependency order** so PostgreSQL shuts down cleanly without corrupting quorum:

1. **Stop Tier 1 Web:** `web-1`, `web-2` *(first set `asg-web-tier` Min=0, Desired=0 so ASG doesn't relaunch them!)*
2. **Stop Tier 2 (8 Microservice EC2s):** `auth-ec2`, `user-ec2`, `product-ec2`, `cart-ec2`, `order-ec2`, `inventory-ec2`, `payment-ec2`, `notification-ec2`
3. **Stop Tier 2 Supporting:** `redis-1`, `rabbitmq-1`
4. **Stop Tier 3 DB Router:** `db-router-1`
5. **Stop Tier 3 Database:** `pg-2` *(replica first)* → wait 10s → **Stop:** `pg-1` *(primary)*
6. **Stop Tier 3 Quorum:** `etcd-3` *(and dedicated `etcd-1`, `etcd-2` if separate)*
7. **Stop Observability:** `monitoring-1`
8. **For multi-day breaks:** Delete NAT Gateway(s) and ALBs (you can recreate them in ~10 minutes) to drop idle costs near \$0/month (only small EBS/S3 storage remains).

**Start order when demoing again:** `etcd` (wait for quorum) → `pg-1`, `pg-2` (verify `patronictl list`) → `db-router-1` → `redis-1`, `rabbitmq-1` → all 8 Microservice EC2s (`auth-ec2` through `notification-ec2`) → `web-1`, `web-2` → `monitoring-1`.
