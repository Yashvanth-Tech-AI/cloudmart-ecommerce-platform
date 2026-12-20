"""RS256 JWT signing (auth-service only) and decentralized verification (all services)."""

from __future__ import annotations

import pathlib
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from ecommerce_shared.common.errors import UnauthorizedError


@dataclass(frozen=True)
class TokenClaims:
    user_id: str
    email: str
    role: str
    jti: str
    token_type: str = "access"


def generate_rsa_keypair() -> tuple[str, str]:
    """Generate an RSA-2048 PEM keypair (for test suites or bootstrap scripts)."""
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")
    public_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")
    return private_pem, public_pem


@lru_cache(maxsize=8)
def load_pem_from_file(path: str) -> str:
    return pathlib.Path(path).read_text(encoding="utf-8")


def resolve_key_material(pem_value: str | None, file_path: str | None) -> str:
    if pem_value:
        return pem_value.replace("\\n", "\n")
    if file_path:
        return load_pem_from_file(file_path)
    raise RuntimeError("JWT key material not configured (set PEM or file path).")


def decode_access_token(
    token: str,
    *,
    public_key_pem: str,
    algorithm: str = "RS256",
    issuer: str = "ecommerce-auth-service",
    audience: str = "ecommerce-platform",
) -> TokenClaims:
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            public_key_pem,
            algorithms=[algorithm],
            issuer=issuer,
            audience=audience,
            options={"require": ["sub", "email", "role", "jti", "exp", "iat", "iss", "aud"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedError("Access token has expired.", code="TOKEN_EXPIRED") from exc
    except jwt.InvalidTokenError as exc:
        raise UnauthorizedError("Invalid authentication token.", code="INVALID_TOKEN") from exc

    if payload.get("type", "access") != "access":
        raise UnauthorizedError("Invalid token type.", code="INVALID_TOKEN_TYPE")

    return TokenClaims(
        user_id=str(payload["sub"]),
        email=str(payload["email"]),
        role=str(payload["role"]),
        jti=str(payload["jti"]),
        token_type="access",
    )
