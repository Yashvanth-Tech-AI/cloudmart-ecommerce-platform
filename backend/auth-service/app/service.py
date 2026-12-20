"""Core authentication, Argon2id hashing, RS256 token issuance, and refresh rotation logic."""

from __future__ import annotations

import hashlib
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from prometheus_client import Counter
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    RateLimitError,
    UnauthorizedError,
)
from ecommerce_shared.common.rabbitmq import RabbitMQPublisher
from ecommerce_shared.logging.logger import get_correlation_id
from ecommerce_shared.security.jwt import resolve_key_material

from .config import AuthSettings
from .models import LoginAuditLog, PasswordResetToken, RefreshToken, UserAuth

logger = logging.getLogger("auth-service.service")

AUTH_FAILURES_TOTAL = Counter(
    "ecommerce_auth_failures_total",
    "Total failed authentication attempts",
    ["reason"],
)

_hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)


def hash_password(plain: str) -> str:
    return _hasher.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return _hasher.verify(hashed, plain)
    except (VerifyMismatchError, InvalidHashError):
        return False


def hash_opaque_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


class AuthService:
    def __init__(self, settings: AuthSettings, publisher: RabbitMQPublisher) -> None:
        self.settings = settings
        self.publisher = publisher

    def _sign_access_token(self, user: UserAuth) -> tuple[str, int]:
        now = _utcnow()
        exp_seconds = self.settings.jwt_access_token_expire_minutes * 60
        private_key = resolve_key_material(
            self.settings.jwt_private_key_pem, self.settings.jwt_private_key_path
        )
        payload = {
            "sub": str(user.id),
            "email": user.email,
            "role": user.role,
            "type": "access",
            "jti": str(uuid.uuid4()),
            "iss": self.settings.jwt_issuer,
            "aud": self.settings.jwt_audience,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(seconds=exp_seconds)).timestamp()),
        }
        token = jwt.encode(payload, private_key, algorithm=self.settings.jwt_algorithm)
        return token, exp_seconds

    async def _issue_token_pair(
        self,
        session: AsyncSession,
        user: UserAuth,
        *,
        family_id: uuid.UUID | None = None,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> tuple[str, str, int, RefreshToken]:
        access_token, expires_in = self._sign_access_token(user)
        raw_refresh = secrets.token_urlsafe(48)
        refresh_row = RefreshToken(
            user_id=user.id,
            family_id=family_id or uuid.uuid4(),
            token_hash=hash_opaque_token(raw_refresh),
            expires_at=_utcnow() + timedelta(days=self.settings.jwt_refresh_token_expire_days),
            ip_address=ip_address,
            user_agent=user_agent,
        )
        session.add(refresh_row)
        await session.flush()
        return access_token, raw_refresh, expires_in, refresh_row

    async def _audit(
        self,
        session: AsyncSession,
        *,
        email: str,
        event_type: str,
        success: bool,
        user_id: uuid.UUID | None = None,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> None:
        session.add(
            LoginAuditLog(
                user_id=user_id,
                email=email,
                event_type=event_type,
                success=success,
                ip_address=ip_address,
                user_agent=user_agent,
                correlation_id=get_correlation_id() or None,
            )
        )

    async def register(
        self,
        session: AsyncSession,
        *,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        ip_address: str | None,
        user_agent: str | None,
    ) -> tuple[UserAuth, str, str, int]:
        normalized_email = email.strip().lower()
        existing = await session.scalar(
            select(UserAuth).where(func.lower(UserAuth.email) == normalized_email)
        )
        if existing is not None:
            raise ConflictError("An account with this email already exists.", code="EMAIL_ALREADY_EXISTS")

        user = UserAuth(
            email=normalized_email,
            password_hash=hash_password(password),
            role="customer",
            is_active=True,
            is_verified=False,
        )
        session.add(user)
        await session.flush()

        access_token, raw_refresh, expires_in, _ = await self._issue_token_pair(
            session, user, ip_address=ip_address, user_agent=user_agent
        )
        await self._audit(
            session,
            email=normalized_email,
            event_type="register",
            success=True,
            user_id=user.id,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        await session.commit()
        await session.refresh(user)

        try:
            await self.publisher.publish(
                "auth.user.registered",
                {
                    "user_id": str(user.id),
                    "email": user.email,
                    "first_name": first_name,
                    "last_name": last_name,
                },
            )
        except Exception as exc:
            logger.warning("Failed to publish auth.user.registered event: %s", exc)

        return user, access_token, raw_refresh, expires_in

    async def login(
        self,
        session: AsyncSession,
        *,
        email: str,
        password: str,
        ip_address: str | None,
        user_agent: str | None,
    ) -> tuple[UserAuth, str, str, int]:
        normalized_email = email.strip().lower()
        user = await session.scalar(
            select(UserAuth).where(func.lower(UserAuth.email) == normalized_email)
        )
        now = _utcnow()

        if user is None:
            AUTH_FAILURES_TOTAL.labels(reason="invalid_credentials").inc()
            await self._audit(
                session,
                email=normalized_email,
                event_type="login",
                success=False,
                ip_address=ip_address,
                user_agent=user_agent,
            )
            await session.commit()
            raise UnauthorizedError("Invalid email or password.", code="INVALID_CREDENTIALS")

        locked_until = _as_utc(user.locked_until)
        if locked_until and locked_until > now:
            AUTH_FAILURES_TOTAL.labels(reason="account_locked").inc()
            await self._audit(
                session,
                email=normalized_email,
                event_type="login_locked",
                success=False,
                user_id=user.id,
                ip_address=ip_address,
                user_agent=user_agent,
            )
            await session.commit()
            raise RateLimitError("Account temporarily locked due to failed login attempts.")

        if not user.is_active:
            AUTH_FAILURES_TOTAL.labels(reason="account_inactive").inc()
            raise ForbiddenError("Account has been deactivated.", code="ACCOUNT_INACTIVE")

        if not verify_password(password, user.password_hash):
            user.failed_login_attempts += 1
            if user.failed_login_attempts >= self.settings.max_failed_login_attempts:
                user.locked_until = now + timedelta(minutes=self.settings.lockout_minutes)
            AUTH_FAILURES_TOTAL.labels(reason="invalid_credentials").inc()
            await self._audit(
                session,
                email=normalized_email,
                event_type="login",
                success=False,
                user_id=user.id,
                ip_address=ip_address,
                user_agent=user_agent,
            )
            await session.commit()
            raise UnauthorizedError("Invalid email or password.", code="INVALID_CREDENTIALS")

        if _hasher.check_needs_rehash(user.password_hash):
            user.password_hash = hash_password(password)

        user.failed_login_attempts = 0
        user.locked_until = None
        user.last_login_at = now

        access_token, raw_refresh, expires_in, _ = await self._issue_token_pair(
            session, user, ip_address=ip_address, user_agent=user_agent
        )
        await self._audit(
            session,
            email=normalized_email,
            event_type="login",
            success=True,
            user_id=user.id,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        await session.commit()
        await session.refresh(user)
        return user, access_token, raw_refresh, expires_in

    async def refresh(
        self,
        session: AsyncSession,
        *,
        raw_refresh_token: str,
        ip_address: str | None,
        user_agent: str | None,
    ) -> tuple[UserAuth, str, str, int]:
        token_hash = hash_opaque_token(raw_refresh_token)
        token_row = await session.scalar(
            select(RefreshToken).where(RefreshToken.token_hash == token_hash)
        )
        now = _utcnow()

        if token_row is None:
            AUTH_FAILURES_TOTAL.labels(reason="refresh_not_found").inc()
            raise UnauthorizedError("Invalid refresh token.", code="INVALID_REFRESH_TOKEN")

        # Reuse detection: if an already-revoked token is replayed, revoke entire token family
        if token_row.revoked_at is not None:
            AUTH_FAILURES_TOTAL.labels(reason="refresh_reuse_detected").inc()
            await session.execute(
                update(RefreshToken)
                .where(RefreshToken.family_id == token_row.family_id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )
            await session.commit()
            raise UnauthorizedError("Refresh token reuse detected. Session revoked.", code="TOKEN_REUSE_DETECTED")

        if _as_utc(token_row.expires_at) <= now:
            token_row.revoked_at = now
            await session.commit()
            raise UnauthorizedError("Refresh token expired.", code="REFRESH_TOKEN_EXPIRED")

        user = await session.get(UserAuth, token_row.user_id)
        if user is None or not user.is_active:
            raise ForbiddenError("Account is inactive or no longer exists.")

        access_token, new_raw_refresh, expires_in, new_row = await self._issue_token_pair(
            session,
            user,
            family_id=token_row.family_id,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        token_row.revoked_at = now
        token_row.replaced_by_id = new_row.id
        await session.commit()
        return user, access_token, new_raw_refresh, expires_in

    async def logout(
        self,
        session: AsyncSession,
        *,
        user_id: uuid.UUID,
        raw_refresh_token: str | None,
    ) -> None:
        now = _utcnow()
        if raw_refresh_token:
            token_hash = hash_opaque_token(raw_refresh_token)
            token_row = await session.scalar(
                select(RefreshToken).where(
                    RefreshToken.token_hash == token_hash,
                    RefreshToken.user_id == user_id,
                )
            )
            if token_row:
                await session.execute(
                    update(RefreshToken)
                    .where(RefreshToken.family_id == token_row.family_id, RefreshToken.revoked_at.is_(None))
                    .values(revoked_at=now)
                )
        else:
            await session.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=now)
            )
        await session.commit()

    async def forgot_password(self, session: AsyncSession, *, email: str) -> str | None:
        normalized_email = email.strip().lower()
        user = await session.scalar(
            select(UserAuth).where(func.lower(UserAuth.email) == normalized_email)
        )
        if user is None or not user.is_active:
            return None

        raw_token = secrets.token_urlsafe(32)
        reset_row = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_opaque_token(raw_token),
            expires_at=_utcnow() + timedelta(minutes=self.settings.password_reset_expire_minutes),
        )
        session.add(reset_row)
        await session.commit()

        try:
            await self.publisher.publish(
                "auth.password.reset_requested",
                {
                    "user_id": str(user.id),
                    "email": user.email,
                    "reset_token": raw_token,
                    "expires_in_minutes": self.settings.password_reset_expire_minutes,
                },
            )
        except Exception as exc:
            logger.warning("Failed to publish auth.password.reset_requested: %s", exc)

        return raw_token if self.settings.expose_reset_token_in_dev else None

    async def reset_password(self, session: AsyncSession, *, raw_token: str, new_password: str) -> None:
        token_hash = hash_opaque_token(raw_token)
        now = _utcnow()
        reset_row = await session.scalar(
            select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
        )
        if reset_row is None or reset_row.used_at is not None or _as_utc(reset_row.expires_at) <= now:
            raise BadRequestError("Invalid or expired password reset token.", code="INVALID_RESET_TOKEN")

        user = await session.get(UserAuth, reset_row.user_id)
        if user is None:
            raise NotFoundError("Account not found.")

        user.password_hash = hash_password(new_password)
        user.failed_login_attempts = 0
        user.locked_until = None
        reset_row.used_at = now

        # Revoke all active refresh sessions after password reset
        await session.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await session.commit()

    async def set_account_status(
        self, session: AsyncSession, *, target_user_id: uuid.UUID, is_active: bool
    ) -> UserAuth:
        user = await session.get(UserAuth, target_user_id)
        if user is None:
            raise NotFoundError("User account not found.")
        user.is_active = is_active
        if not is_active:
            await session.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=_utcnow())
            )
        await session.commit()
        await session.refresh(user)
        return user
