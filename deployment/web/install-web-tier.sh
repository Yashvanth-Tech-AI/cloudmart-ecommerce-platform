#!/usr/bin/env bash
# ==============================================================================
# Install & Deploy Web Tier (Nginx + Next.js) on Ubuntu 24.04 LTS EC2
# Run as root / sudo on Web EC2 #1 (AZ-a) and Web EC2 #2 (AZ-b).
# ==============================================================================
set -euo pipefail

REPO_SRC="${1:-/opt/ecommerce-src}"

apt-get update -y
apt-get install -y curl ca-certificates gnupg nginx logrotate

# Install Node.js 22 LTS via NodeSource
if ! command -v node >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
fi

id -u ecommerce-web >/dev/null 2>&1 || useradd --system --home /opt/ecommerce/frontend --shell /usr/sbin/nologin ecommerce-web

mkdir -p /opt/ecommerce/frontend /etc/ecommerce /var/log/ecommerce
rsync -a --delete --exclude node_modules --exclude .next "${REPO_SRC}/frontend/" /opt/ecommerce/frontend/
chown -R ecommerce-web:ecommerce-web /opt/ecommerce/frontend /var/log/ecommerce

if [[ ! -f /etc/ecommerce/frontend.env ]]; then
    cp /opt/ecommerce/frontend/.env.example /etc/ecommerce/frontend.env
    chown root:ecommerce-web /etc/ecommerce/frontend.env
    chmod 0640 /etc/ecommerce/frontend.env
    echo "IMPORTANT: Edit /etc/ecommerce/frontend.env with your Internal ALB URL before starting!"
fi

sudo -u ecommerce-web bash -c "cd /opt/ecommerce/frontend && npm ci && npm run build"

cp "${REPO_SRC}/deployment/web/ecommerce-frontend.service" /etc/systemd/system/ecommerce-frontend.service
cp "${REPO_SRC}/deployment/web/nginx-cloudmart.conf" /etc/nginx/sites-available/cloudmart
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/cloudmart /etc/nginx/sites-enabled/cloudmart

nginx -t
systemctl daemon-reload
systemctl enable --now ecommerce-frontend.service
systemctl enable --now nginx.service
systemctl reload nginx.service

echo "Verifying Web Tier health..."
sleep 2
curl -fsS http://127.0.0.1/healthz
echo ""
echo "Web Tier deployment complete!"
