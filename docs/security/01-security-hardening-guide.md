# 01. Security & Hardening Architecture Guide

## 1. AWS Infrastructure Security Controls
- **Zero Public IPs on Workload EC2s:** Web, Application, Redis, RabbitMQ, DB Router, PostgreSQL, etcd, and Monitoring instances reside exclusively in private subnets with no public IPv4 addresses.
- **No Public SSH (`:22`):** Administrative access uses **AWS Systems Manager (SSM) Session Manager** via the `AmazonSSMManagedInstanceCore` IAM policy, eliminating bastion hosts and SSH key sprawl.
- **SG-to-SG Least Privilege:** Every tier accepts ingress exclusively from the upstream tier's Security Group ID (never `0.0.0.0/0` except Public ALB `:80/:443`).
- **Encryption at Rest:** Enable EBS default KMS encryption on all EC2 volumes and SSE-S3/KMS + pgBackRest AES-256-CBC encryption on the backup S3 bucket.
- **Audit Logging:** Enable AWS CloudTrail (multi-region trail logging management events & S3 data events to a locked S3 bucket) + VPC Flow Logs on private subnets.

## 2. Linux & systemd Hardening
- Applied via [harden-ubuntu-ec2.sh](file:///d:/MY%20PROJECTS/3-tier-application/scripts/deployment/harden-ubuntu-ec2.sh):
  - Dedicated non-login system user per service (`ecommerce-web`, `ecommerce-auth` .. `ecommerce-notification`, `postgres`, `etcd`, `redis`, `rabbitmq`).
  - Environment secret files stored in `/etc/ecommerce/*.env` owned by `root:<service_user>` with `chmod 0640`.
  - Every systemd unit enforces `NoNewPrivileges=true`, `PrivateTmp=true`, `ProtectSystem=strict`, and `ProtectHome=true`.
  - Unattended security updates, kernel `rp_filter`/`tcp_syncookies`, and daily `logrotate` retention (14 days).

## 3. Application Security Controls
| Control | Implementation |
| :--- | :--- |
| **Password Hashing** | Argon2id (`time_cost=3`, `memory_cost=64 MiB`, `parallelism=2`) in `auth-service` |
| **Asymmetric JWTs (RS256)** | Only `auth-service` possesses `jwt_private.pem`; all other 7 services verify locally using `jwt_public.pem` |
| **Refresh Token Reuse Detection** | Opaque SHA-256 hashed refresh tokens rotated on every use; replay revokes the entire session `family_id` |
| **Brute-Force Protection** | Account lockout after 5 failed attempts (15m) + Nginx `limit_req` on `/api/auth/` (`10 req/min`) |
| **XSS-Proof Token Storage** | Next.js BFF stores JWTs exclusively in `HttpOnly`, `Secure`, `SameSite=Lax` cookies |
| **CSRF Defense** | `SameSite=Lax` + Origin/Host verification + mandatory `X-Requested-With: XMLHttpRequest` on all mutating BFF routes |
| **RBAC** | Server-side `require_admin` dependency enforced on product catalog writes, inventory writes, admin order updates, and account status toggles |
| **SQL Injection Prevention** | 100% SQLAlchemy 2.x parameterized queries; zero raw string interpolation |
| **PCI Safety** | `payment-service` strictly forbids extra fields (`ConfigDict(extra="forbid")`), rejecting any raw PAN/CVV payload with `422` |
| **Secret Redaction** | Structured JSON logger (`shared/logging/logger.py`) redacts `password`, `token`, `secret`, `authorization`, `cvv`, and `card_number` patterns before stdout |
| **Request Size & Security Headers** | `RequestSizeLimitMiddleware` (2 MiB on microservices, 10 MiB on Nginx) + `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `HSTS`, `Referrer-Policy` |
