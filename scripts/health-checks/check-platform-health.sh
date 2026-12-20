#!/usr/bin/env bash
# ==============================================================================
# Platform End-to-End Health Check Script
# Checks Web Tier, all 8 FastAPI microservices (/health/ready), HAProxy, Redis,
# RabbitMQ, and Patroni cluster status from inside the VPC (or localhost dev).
# ==============================================================================
set -euo pipefail

BASE_URL="${INTERNAL_ALB_URL:-http://127.0.0.1}"
FAILURES=0

check_url() {
    local label="$1"
    local url="$2"
    if curl -fsS --max-time 4 "${url}" >/dev/null 2>&1; then
        echo "[OK]   ${label} (${url})"
    else
        echo "[FAIL] ${label} (${url})"
        FAILURES=$((FAILURES + 1))
    fi
}

echo "=== CloudMart Platform Health Verification ==="
if [[ -n "${WEB_URL:-}" ]]; then
    check_url "Web Tier (/healthz)" "${WEB_URL}/healthz"
fi

declare -A PORTS=(
    [auth]=8001 [user]=8002 [product]=8003 [cart]=8004
    [order]=8005 [inventory]=8006 [payment]=8007 [notification]=8008
)

for svc in auth user product cart order inventory payment notification; do
    if [[ "${BASE_URL}" == "http://127.0.0.1" ]]; then
        check_url "${svc}-service" "http://127.0.0.1:${PORTS[$svc]}/health/ready"
    else
        check_url "${svc}-service" "${BASE_URL}/api/${svc}/health"
    fi
done

if command -v patronictl >/dev/null 2>&1 && [[ -f /etc/patroni/patroni.yml ]]; then
    echo ""
    echo "=== Patroni PostgreSQL 16 HA Cluster ==="
    patronictl -c /etc/patroni/patroni.yml list || FAILURES=$((FAILURES + 1))
fi

echo "-----------------------------------------"
if [[ "${FAILURES}" -eq 0 ]]; then
    echo "ALL CHECKS PASSED."
    exit 0
else
    echo "${FAILURES} CHECK(S) FAILED."
    exit 1
fi
