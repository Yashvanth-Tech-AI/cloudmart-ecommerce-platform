# AWS Three-Tier E-Commerce Microservices Platform

A production-style, three-tier, highly available e-commerce platform designed for manual deployment directly onto Ubuntu 24.04 LTS AWS EC2 instances (no Docker, no Kubernetes, no AWS RDS/Aurora).

## Architecture at a Glance

- **Tier 1 (Web / Presentation):** Next.js (App Router) + React + TypeScript + Tailwind CSS behind Nginx reverse proxy on Private Web Subnets, fronted by an Internet-facing Application Load Balancer (HTTPS via ACM) and Route 53.
- **Tier 2 (Application / Microservices):** Eight independently deployable Python 3.12 FastAPI microservices on Private Application Subnets behind an Internal ALB, backed by Redis (cache-aside) and RabbitMQ (asynchronous events, durable queues, DLQ, retries).
- **Tier 3 (Database / Data HA):** Self-managed PostgreSQL 16 installed directly on EC2 in Private Database Subnets with 1 Primary + 2 Read Replicas managed by Patroni + 3-node etcd quorum, routed via HAProxy (read/write split) and pooled via PgBouncer (transaction pooling), with pgBackRest continuous WAL archiving & encrypted backups to Amazon S3.
- **Observability & Operations:** Prometheus, Grafana, Alertmanager, Node Exporter, PostgreSQL Exporter, Redis Exporter, RabbitMQ Prometheus plugin, FastAPI `/metrics`, CloudWatch Agent, systemd units, and automated health/failover/backup scripts.

## Repository Layout

```text
.
├── frontend/               # Next.js App Router e-commerce storefront & admin console
├── backend/
│   ├── auth-service/       # Port 8001 - Auth, Argon2id, RS256 JWT, refresh tokens, RBAC
│   ├── user-service/       # Port 8002 - Customer profiles & shipping addresses
│   ├── product-service/    # Port 8003 - Product catalog, categories, search, Redis cache
│   ├── cart-service/       # Port 8004 - Shopping cart & server-side pricing validation
│   ├── order-service/      # Port 8005 - Checkout Saga orchestrator, Outbox, Idempotency
│   ├── inventory-service/  # Port 8006 - Stock management, pessimistic locking, reservations
│   ├── payment-service/    # Port 8007 - Mock payment provider, state machine, refunds
│   └── notification-service/ # Port 8008 - RabbitMQ event consumer & SMTP/SES notifications
├── shared/                 # Reusable common, security, logging & observability library
├── database/               # PostgreSQL 16 schemas, RBAC roles, migrations, seeds, scripts
├── infrastructure/         # AWS VPC, subnets, SGs, ALBs, ASGs, DNS, monitoring, backup specs
├── deployment/             # systemd units, Nginx, Patroni, etcd, HAProxy, PgBouncer, Redis, RabbitMQ
├── scripts/                # Health checks, deployment, backup, restore, and test runners
├── docs/                   # Comprehensive architecture, DBA, security, ops & API guides
├── tests/                  # Unit, integration, end-to-end, and failure test suites
├── .env.example            # Complete externalized configuration template (no secrets)
└── .gitignore
```

## Microservices Quick Reference

| Service | Port | Internal ALB Route | Database | Primary Responsibility |
| :--- | :---: | :--- | :--- | :--- |
| `auth-service` | `8001` | `/api/auth/*` | `auth_db` | Registration, Argon2id hashing, RS256 JWT, refresh rotation, RBAC |
| `user-service` | `8002` | `/api/users/*` | `user_db` | Customer profiles, contact info, shipping addresses |
| `product-service` | `8003` | `/api/products/*` | `product_db` | Catalog, categories, search, featured products, Redis caching |
| `cart-service` | `8004` | `/api/cart/*` | `cart_db` | Cart CRUD, subtotal/tax/shipping calculations, stock/price validation |
| `order-service` | `8005` | `/api/orders/*` | `order_db` | Checkout Saga orchestration, idempotency, order lifecycle, outbox |
| `inventory-service` | `8006` | `/api/inventory/*` | `inventory_db` | Stock levels, atomic reserve/release, oversell prevention, low-stock alerts |
| `payment-service` | `8007` | `/api/payments/*` | `payment_db` | Payment initiation, confirmation, failure handling, refunds (mock gateway) |
| `notification-service` | `8008` | `/api/notifications/*` | `notification_db` | Async RabbitMQ consumer, email templates, delivery log & retries |

## Documentation Index

### Phase 1: Architecture & Design
1. [System & Microservices Architecture](docs/architecture/01-system-architecture.md)
2. [AWS Networking, Load Balancing & Deployment Topology](docs/architecture/02-aws-networking-and-topology.md)
3. [Cost Awareness, Free Tier & Production Topologies](docs/architecture/03-cost-and-deployment-topologies.md)
4. [Technology Stack & Dependency Matrix](docs/architecture/04-dependencies-and-tech-stack.md)
5. [Central API Contracts & Endpoint Catalog](docs/api/01-api-contracts.md)
6. [Database Ownership, HA Topology, Caching & Messaging Design](docs/database/01-database-ownership-and-ha.md)

*(Subsequent phases add Database DDL/RBAC, Backend Microservices, Next.js Frontend, Supporting Services configs, Deployment & systemd artifacts, Security/DR/Monitoring guides, and Automated Test Suites.)*

## Important Prototype Caveats

- **No AWS resources are provisioned automatically.** All infrastructure specifications and Ubuntu 24.04 LTS setup scripts are generated for manual execution on your AWS account.
- **Not Free-Tier-Zero-Cost if deployed at full scale.** NAT Gateways, Application Load Balancers, multi-AZ data transfer, and >750 EC2 hours/month incur AWS charges. See [Cost Awareness & Topologies](docs/architecture/03-cost-and-deployment-topologies.md) before launching instances.
- **Mock Payment Provider.** `payment-service` simulates payment authorization/capture/refund without storing PAN/CVV or connecting to a live PCI-DSS processor.
