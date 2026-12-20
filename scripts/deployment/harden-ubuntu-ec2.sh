#!/usr/bin/env bash
# ==============================================================================
# Ubuntu 24.04 LTS EC2 Security Hardening Baseline
# Run once as root on every EC2 instance before deploying services.
# ==============================================================================
set -euo pipefail

apt-get update -y
apt-get install -y unattended-upgrades ufw fail2ban logrotate

# 1. Configure unattended security updates (no unexpected mid-day auto-reboots)
cat <<'EOF' > /etc/apt/apt.conf.d/20auto-upgrades
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

# 2. Harden SSH (recommend disabling SSH completely once AWS SSM Session Manager is verified)
if [[ -f /etc/ssh/sshd_config ]]; then
    cat <<'EOF' > /etc/ssh/sshd_config.d/99-cloudmart-hardening.conf
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
X11Forwarding no
MaxAuthTries 3
ClientAliveInterval 300
ClientAliveCountMax 2
EOF
    systemctl reload ssh || true
fi

# 3. Configure logrotate for /var/log/ecommerce
cat <<'EOF' > /etc/logrotate.d/ecommerce
/var/log/ecommerce/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
EOF

# 4. Kernel network hardening
cat <<'EOF' > /etc/sysctl.d/99-cloudmart-security.conf
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.rp_filter = 1
net.ipv4.tcp_syncookies = 1
EOF
sysctl --system >/dev/null

echo "Ubuntu 24.04 security baseline applied."
echo "Next: Configure host-specific UFW rules matching your AWS Security Group ports."
