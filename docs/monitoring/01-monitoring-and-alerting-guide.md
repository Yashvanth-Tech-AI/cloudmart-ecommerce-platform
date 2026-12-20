# 01. Monitoring, Observability & Alerting Guide

## 1. Exporter & Telemetry Topology

| Tier / Component | Exporter / Endpoint | Port | Key Metrics Collected |
| :--- | :--- | :---: | :--- |
| **All EC2 Hosts** | `node_exporter` + CloudWatch Agent | `9100` | CPU, memory, disk space, disk I/O, network traffic, uptime |
| **8 FastAPI Microservices** | Native Prometheus `/metrics` | `8001–8008` | `ecommerce_http_requests_total`, `ecommerce_http_request_duration_seconds`, `ecommerce_http_errors_total`, `ecommerce_auth_failures_total`, `ecommerce_cache_hits_total`, `ecommerce_notifications_total` |
| **PostgreSQL 16 Nodes** | `postgres_exporter` + Patroni `/metrics` | `9187`, `8008` | `patroni_master`, `patroni_timeline`, `pg_replication_lag`, `pg_stat_activity_count`, locks, deadlocks, WAL generation, DB size |
| **etcd Quorum** | Native `/metrics` | `2379` | Quorum membership, leader changes, disk fsync latency |
| **HAProxy & PgBouncer** | Built-in Prometheus + `pgbouncer_exporter` | `8404`, `9127` | Backend UP/DOWN, active/waiting pooled connections, query wait time |
| **Redis 7** | `redis_exporter` | `9121` | Hit/miss ratio, memory utilization, evictions, connected clients |
| **RabbitMQ** | `rabbitmq_prometheus` plugin | `15692` | Queue depth, ready/unacked messages, DLQ message count, active consumers |

## 2. Configuration Files
- Prometheus scrape config: [prometheus.yml](file:///d:/MY%20PROJECTS/3-tier-application/deployment/monitoring/prometheus.yml)
- Alert rules (15 actionable alerts): [alerts.yml](file:///d:/MY%20PROJECTS/3-tier-application/deployment/monitoring/alerts.yml)
- Alertmanager AWS SES/SMTP template: [alertmanager.yml.template](file:///d:/MY%20PROJECTS/3-tier-application/deployment/monitoring/alertmanager.yml.template)
- Grafana dashboard JSON (ready to import): [grafana-dashboard-ecommerce.json](file:///d:/MY%20PROJECTS/3-tier-application/infrastructure/monitoring/grafana-dashboard-ecommerce.json)
- CloudWatch Agent memory/disk config (for ASG scaling): [cloudwatch-agent-config.json](file:///d:/MY%20PROJECTS/3-tier-application/infrastructure/monitoring/cloudwatch-agent-config.json)

## 3. Rendering Alertmanager Secrets Safely
Never paste SMTP passwords directly into Git. Populate `/etc/ecommerce/alertmanager.env` (`chmod 0600`) and render:
```bash
set -a; source /etc/ecommerce/alertmanager.env; set +a
envsubst < deployment/monitoring/alertmanager.yml.template | sudo tee /etc/alertmanager/alertmanager.yml >/dev/null
sudo chmod 0640 /etc/alertmanager/alertmanager.yml
sudo systemctl restart alertmanager
```
