#!/usr/bin/env bash
# ==============================================================================
# Generate RS256 Asymmetric JWT Keypair (2048-bit RSA)
# ==============================================================================
# Place jwt_private.pem ONLY on auth-service EC2 (chown root:ecommerce-auth, 0640).
# Distribute jwt_public.pem to ALL 8 microservices (chown root:root, 0644).
# ==============================================================================
set -euo pipefail

OUT_DIR="${1:-/etc/ecommerce/keys}"
mkdir -p "${OUT_DIR}"
umask 077

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "${OUT_DIR}/jwt_private.pem"
openssl rsa -pubout -in "${OUT_DIR}/jwt_private.pem" -out "${OUT_DIR}/jwt_public.pem"

chmod 0640 "${OUT_DIR}/jwt_private.pem"
chmod 0644 "${OUT_DIR}/jwt_public.pem"

echo "Generated RS256 keypair in ${OUT_DIR}:"
echo "  Private key (AUTH-SERVICE ONLY): ${OUT_DIR}/jwt_private.pem"
echo "  Public key  (ALL 8 SERVICES):    ${OUT_DIR}/jwt_public.pem"
