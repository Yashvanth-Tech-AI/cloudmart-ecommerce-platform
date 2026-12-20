#!/usr/bin/env bash
# ==============================================================================
# Deploy an Independent FastAPI Microservice on Ubuntu 24.04 LTS EC2
# ==============================================================================
# Usage:
#   sudo ./scripts/deployment/deploy-microservice.sh product-service 8003 /opt/ecommerce-src
#
# Creates dedicated OS user (ecommerce-<svc>), isolated Python 3.12 virtualenv,
# installs shared + service requirements, installs hardened systemd unit, and
# verifies /health/ready.
# ==============================================================================
set -euo pipefail

SERVICE_NAME="${1:?Usage: $0 <service-name> <port> [repo-src]}"
PORT="${2:?Usage: $0 <service-name> <port> [repo-src]}"
REPO_SRC="${3:-/opt/ecommerce-src}"

SHORT_NAME="${SERVICE_NAME%-service}"
LINUX_USER="ecommerce-${SHORT_NAME}"
TARGET_DIR="/opt/ecommerce/${SERVICE_NAME}"
SHARED_DIR="/opt/ecommerce/shared"
ENV_FILE="/etc/ecommerce/${SERVICE_NAME}.env"
UNIT_NAME="ecommerce-${SHORT_NAME}.service"

apt-get update -y
apt-get install -y python3.12 python3.12-venv python3-dev libpq-dev rsync curl

id -u "${LINUX_USER}" >/dev/null 2>&1 || useradd --system --home "${TARGET_DIR}" --shell /usr/sbin/nologin "${LINUX_USER}"

mkdir -p "${TARGET_DIR}" "${SHARED_DIR}" /etc/ecommerce /etc/ecommerce/keys /var/log/ecommerce
rsync -a --delete "${REPO_SRC}/shared/" "${SHARED_DIR}/"
rsync -a --delete --exclude .venv --exclude __pycache__ "${REPO_SRC}/backend/${SERVICE_NAME}/" "${TARGET_DIR}/"

chown -R "${LINUX_USER}:${LINUX_USER}" "${TARGET_DIR}"
chown -R root:root "${SHARED_DIR}"
chmod -R a+rX "${SHARED_DIR}"
touch "/var/log/ecommerce/${SERVICE_NAME}.log" "/var/log/ecommerce/${SERVICE_NAME}.err.log"
chown "${LINUX_USER}:${LINUX_USER}" "/var/log/ecommerce/${SERVICE_NAME}.log" "/var/log/ecommerce/${SERVICE_NAME}.err.log"

if [[ ! -f "${ENV_FILE}" ]]; then
    cp "${TARGET_DIR}/.env.example" "${ENV_FILE}"
    chown "root:${LINUX_USER}" "${ENV_FILE}"
    chmod 0640 "${ENV_FILE}"
    echo "WARNING: Created ${ENV_FILE} from template — edit secrets before starting!"
fi

if [[ ! -d "${TARGET_DIR}/.venv" ]]; then
    sudo -u "${LINUX_USER}" python3.12 -m venv "${TARGET_DIR}/.venv"
fi

sudo -u "${LINUX_USER}" "${TARGET_DIR}/.venv/bin/pip" install --upgrade pip
sudo -u "${LINUX_USER}" "${TARGET_DIR}/.venv/bin/pip" install -e "${SHARED_DIR}"
grep -v "^-e " "${TARGET_DIR}/requirements.txt" > "/tmp/${SERVICE_NAME}-reqs.txt"
sudo -u "${LINUX_USER}" "${TARGET_DIR}/.venv/bin/pip" install -r "/tmp/${SERVICE_NAME}-reqs.txt"
rm -f "/tmp/${SERVICE_NAME}-reqs.txt"

cp "${REPO_SRC}/deployment/microservices/${UNIT_NAME}" "/etc/systemd/system/${UNIT_NAME}"
systemctl daemon-reload
systemctl enable "${UNIT_NAME}"
systemctl restart "${UNIT_NAME}"

sleep 2
echo "Checking ${SERVICE_NAME} health on :${PORT}..."
curl -fsS "http://127.0.0.1:${PORT}/health/live"
echo ""
curl -fsS "http://127.0.0.1:${PORT}/health/ready" || echo "NOTE: /health/ready returned non-200 (verify DB credentials in ${ENV_FILE})"
echo ""
echo "Deployment of ${UNIT_NAME} completed."
