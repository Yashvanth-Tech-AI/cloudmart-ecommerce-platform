# 03. AWS Free Tier, Cost Awareness & Deployment Topologies

> **Critical Warning:** This complete multi-AZ architecture **cannot** run 24/7 for \$0 under the AWS Free Tier. Several core networking and compute resources incur hourly and data-processing fees from the first hour they are provisioned. Plan your budget and stop/teardown non-essential resources between demonstrations.

---

## 1. Explicit Non-Free AWS Resource Cost Breakdown (`us-east-1` Approximate)

| AWS Resource | Free Tier Eligible? | Approximate Cost | Cost Optimization Notes |
| :--- | :---: | :--- | :--- |
| **NAT Gateway** | **No** | ~\$0.045/hr (~\$32.85/mo **each**) + \$0.045/GB processed | Two NAT Gateways = ~\$65.70/mo + traffic. For demos, use 1 NAT GW (or an `fck-nat` `t3.nano` NAT instance) and delete when idle! |
| **Application Load Balancer (ALB)** | Limited (legacy accounts: 750h shared; new accounts: credit-based) | ~\$0.0225/hr (~\$16.43/mo **each**) + LCU charges | Running both Public ALB and Internal ALB costs ~\$33/mo if beyond free allowance. |
| **EC2 Instances (`t3.micro` / `t3.small`)** | 750 hrs/mo total across **all** eligible instances combined | `t3.micro` ~\$0.0104/hr (~\$7.59/mo); `t3.small` ~\$0.0208/hr (~\$15.18/mo) | 10 `t3.micro` instances running 24/7 = 7,300 hrs/mo (10x over 750h Free Tier!). Stopping instances stops hourly compute billing (EBS still bills). |
| **EBS `gp3` Storage** | 30 GB/mo total | ~\$0.08/GB-month above 30 GB | Keep prototype root volumes at 10–15 GB each; PostgreSQL data volumes at 20 GB. |
| **Public IPv4 Addresses** | 750 hrs/mo for attached IPs | \$0.005/hr (~\$3.65/mo) per IPv4 | Private EC2 instances have **no** public IPs (cheaper AND more secure!). |
| **Cross-AZ Data Transfer** | **No** | \$0.01/GB each direction (\$0.02/GB round trip) | Replication WAL, ALB cross-zone traffic, and app-to-DB calls across AZs incur minor per-GB fees. |
| **Route 53 Hosted Zone** | **No** | \$0.50/month per hosted zone | Very low cost; optional if testing via Public ALB DNS name during demos. |
| **Amazon S3 (pgBackRest)** | 5 GB / 20k GET / 2k PUT | ~\$0.023/GB-month | Always attach a **Free S3 Gateway VPC Endpoint** so WAL archives bypass the NAT Gateway. |
| **CloudWatch Custom Metrics** | 10 custom metrics free | \$0.30/metric/month above 10 | Prefer self-hosted Prometheus + Grafana on EC2 for bulk metrics to avoid CloudWatch metric sprawl. |

---

## 2. Two Deployment Topologies

Because every microservice is an independent systemd unit, you can deploy the exact same codebase in either a **Low-Cost Demo Topology** or a **Recommended Production Topology**.

### Topology A: Low-Cost Demonstration Topology (Demo / Interview Mode)
Designed for 2–4 hour live demonstrations where you start instances before presenting and stop them afterward (estimated ~\$1.50–\$3.00 per 4-hour demo session, or ~\$15–\$30/mo if kept stopped most of the month):

| Host | Instance Type | AZ | Components Hosted |
| :--- | :--- | :---: | :--- |
| `web-1` | `t3.small` | AZ-a | Nginx + Next.js (Node build needs ~2 GB RAM; or build on CI/local and deploy `.next` onto `t3.micro`) |
| `web-2` | `t3.small` | AZ-b | Nginx + Next.js (keeps 2-AZ Public ALB HA intact) |
| `app-node-1` | `t3.small` | AZ-a | 4 independent systemd FastAPI services (`auth`, `user`, `product`, `cart`) + Redis |
| `app-node-2` | `t3.small` | AZ-b | 4 independent systemd FastAPI services (`order`, `inventory`, `payment`, `notification`) + RabbitMQ |
| `db-router-1` | `t3.micro` | AZ-a | HAProxy + PgBouncer |
| `pg-1` | `t3.small` | AZ-a | PostgreSQL 16 + Patroni + etcd-1 (co-located) |
| `pg-2` | `t3.small` | AZ-b | PostgreSQL 16 + Patroni + etcd-2 (co-located) |
| `etcd-3` *(or `pg-3`)* | `t3.micro` | AZ-c | etcd-3 tie-breaker (+ optional PostgreSQL Replica 2) |
| `monitoring-1` | `t3.small` | AZ-a | Prometheus + Grafana + Alertmanager |

**Documented Availability Trade-offs of Low-Cost Demo Topology:**
1. **Single NAT Gateway (AZ-a):** Losing AZ-a interrupts outbound internet (SSM/SES/apt) for AZ-b private instances, though existing internal VPC traffic continues.
2. **Co-located Microservices (4 per App EC2):** Individual services remain separate OS users, separate virtualenvs, separate systemd units, and separate Internal ALB target groups, so they can be promoted to dedicated ASGs without code changes — however, a noisy neighbor or host reboot affects 4 services simultaneously.
3. **Single DB Router (`db-router-1`):** HAProxy + PgBouncer on 1 node is a temporary single point of failure (SPOF); in production, run 2 DB Router nodes across AZ-a and AZ-b behind an Internal Network Load Balancer (NLB).
4. **Co-located etcd + PostgreSQL:** Heavy PostgreSQL disk I/O can starve etcd `fsync` latency (risking spurious leader elections). Acceptable for low-load demos; production MUST isolate etcd onto dedicated instances with fast SSD/gp3 IOPS.
5. **Single Redis & Single RabbitMQ:** Losing Redis gracefully falls back to PostgreSQL reads; losing RabbitMQ pauses async delivery while Order Outbox buffers events in PostgreSQL until RabbitMQ returns.

---

### Topology B: Recommended Production Topology

| Component | Topology | Instance Sizing (Starting Baseline) | HA / Failover Mechanism |
| :--- | :--- | :--- | :--- |
| **NAT Gateways** | 1 per AZ (AZ-a, AZ-b, AZ-c) | Managed AWS NAT GW | AZ-local outbound isolation |
| **Web Tier** | ASG min 2, max 6 across AZ-a/b/c | `t3.medium` / `c6i.large` | Public ALB + ELB health checks |
| **Microservices (x8)** | 8 separate ASGs (min 2 each across AZ-a/b) | `t3.small` to `c6i.large` per service profile | Internal ALB target groups + independent scaling |
| **Redis** | 1 Primary + 2 Replicas + 3 Sentinels | `r6i.large` (memory-optimized) | Redis Sentinel automatic failover |
| **RabbitMQ** | 3-node cluster with Quorum Queues | `m6i.large` across AZ-a/b/c | Raft consensus per queue |
| **DB Routing** | 2+ HAProxy + PgBouncer nodes behind Internal NLB | `c6i.large` across AZ-a/b | Internal NLB health checks on `:6432`/`:6433` |
| **PostgreSQL + Patroni** | 1 Primary + 2 Sync/Async Replicas | `r6i.xlarge` + dedicated `gp3` (3000+ IOPS) across AZ-a/b/c | Patroni automated failover + `pg_rewind` |
| **etcd Quorum** | 3 dedicated nodes | `t3.small` + dedicated `gp3` across AZ-a/b/c | Raft quorum (survives 1 AZ/node loss) |
| **Monitoring** | Dedicated Prometheus/Grafana/Alertmanager | `m6i.large` | Long-term metrics storage / EBS snapshots |

---

## 3. Stopping Non-Essential Instances Safely

When pausing your AWS demo environment to save compute costs:
1. **Stop in order:** `web-*` -> `app-*` -> `db-router-*` -> `pg-2`, `pg-3` -> `pg-1` -> `etcd-*` -> `monitoring-1`.
2. **Start in reverse order:** `etcd-*` (wait for healthy quorum) -> `pg-1`, `pg-2`, `pg-3` (verify `patronictl list`) -> `db-router-*` -> Redis & RabbitMQ -> `app-*` -> `web-*` -> `monitoring-1`.
3. **Remember non-EC2 hourly charges:** Deleting NAT Gateways and ALBs between long breaks (days/weeks) saves ~\$65–\$100/month; you can recreate them quickly using the specifications in `infrastructure/`.

---

## 4. Prototype Limitations vs. Full Enterprise Production Controls

| Area | Prototype Implementation | Required for Real Production |
| :--- | :--- | :--- |
| **Payments** | Mock payment provider simulating approve/decline/refund | PCI-DSS compliant PSP (Stripe/Adyen) with tokenized hosted fields & webhook signature verification |
| **Secrets Management** | Restricted `/etc/ecommerce/*.env` (`chmod 0640`) + documented SSM Parameter Store / Secrets Manager integration | Automated AWS Secrets Manager rotation with dynamic DB credentials & short-lived IAM roles |
| **Internal TLS** | Documented self-signed/Private CA TLS for PostgreSQL & RabbitMQ; HTTP behind Internal ALB inside private VPC | AWS Private CA (ACM PCA) mTLS across all internal hops (ALB -> App -> PgBouncer -> PG -> etcd) |
| **Web Application Firewall** | Nginx rate-limiting + security headers | AWS WAFv2 attached to Public ALB + AWS Shield + CloudFront CDN for static assets |
| **CI/CD & Immutable AMIs** | Shell deployment scripts + systemd units on EC2 | Packer Golden AMIs + GitHub Actions/CodePipeline blue/green ASG instance refresh |
| **Distributed Tracing** | Correlation IDs (`X-Correlation-ID`) + structured JSON logs | OpenTelemetry collector + Tempo / Jaeger / AWS X-Ray spans |
