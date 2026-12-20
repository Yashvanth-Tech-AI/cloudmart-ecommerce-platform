"""Reusable FastAPI authentication & RBAC dependencies bound to service settings."""

from __future__ import annotations

import hmac
from collections.abc import Callable

from fastapi import Depends, Header
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from ecommerce_shared.common.config import BaseServiceSettings
from ecommerce_shared.common.errors import ForbiddenError, UnauthorizedError
from ecommerce_shared.security.jwt import TokenClaims, decode_access_token, resolve_key_material

bearer_scheme = HTTPBearer(auto_error=False)


def build_auth_dependencies(get_settings: Callable[[], BaseServiceSettings]):
    """Create service-bound auth dependencies without global mutable state."""

    async def get_current_user(
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    ) -> TokenClaims:
        if credentials is None or credentials.scheme.lower() != "bearer":
            raise UnauthorizedError("Missing Bearer token.")
        settings = get_settings()
        public_key = resolve_key_material(settings.jwt_public_key_pem, settings.jwt_public_key_path)
        return decode_access_token(
            credentials.credentials,
            public_key_pem=public_key,
            algorithm=settings.jwt_algorithm,
            issuer=settings.jwt_issuer,
            audience=settings.jwt_audience,
        )

    async def get_optional_user(
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    ) -> TokenClaims | None:
        if credentials is None:
            return None
        return await get_current_user(credentials)

    async def require_admin(user: TokenClaims = Depends(get_current_user)) -> TokenClaims:
        if user.role != "admin":
            raise ForbiddenError("Administrator privileges are required for this operation.")
        return user

    async def require_internal_service(
        x_internal_service_token: str | None = Header(default=None, alias="X-Internal-Service-Token"),
    ) -> bool:
        settings = get_settings()
        expected = settings.internal_service_token
        if not expected or not x_internal_service_token:
            raise UnauthorizedError("Internal service authentication required.")
        if not hmac.compare_digest(x_internal_service_token, expected):
            raise ForbiddenError("Invalid internal service token.")
        return True

    async def require_internal_or_admin(
        credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
        x_internal_service_token: str | None = Header(default=None, alias="X-Internal-Service-Token"),
    ) -> TokenClaims | None:
        settings = get_settings()
        if (
            x_internal_service_token
            and settings.internal_service_token
            and hmac.compare_digest(x_internal_service_token, settings.internal_service_token)
        ):
            return None
        user = await get_current_user(credentials)
        if user.role != "admin":
            raise ForbiddenError("Administrator or internal service authorization required.")
        return user

    return {
        "get_current_user": get_current_user,
        "get_optional_user": get_optional_user,
        "require_admin": require_admin,
        "require_internal_service": require_internal_service,
        "require_internal_or_admin": require_internal_or_admin,
    }
