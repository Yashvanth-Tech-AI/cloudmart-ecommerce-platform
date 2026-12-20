"""HTTP API routes for Auth Service."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import NotFoundError
from ecommerce_shared.security.jwt import TokenClaims

from .models import UserAuth
from .schemas import (
    AccountStatusUpdateRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LogoutRequest,
    MessageResponse,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    TokenPairResponse,
    UserAuthResponse,
)
from .service import AuthService


def build_auth_router(
    *,
    get_db,
    get_auth_service,
    get_current_user,
    require_admin,
) -> APIRouter:
    router = APIRouter(tags=["Authentication"])

    def _client_meta(request: Request) -> tuple[str | None, str | None]:
        forwarded = request.headers.get("x-forwarded-for")
        ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else None)
        ua = request.headers.get("user-agent")
        return ip, ua

    @router.post("/register", response_model=TokenPairResponse, status_code=status.HTTP_201_CREATED)
    async def register(
        body: RegisterRequest,
        request: Request,
        session: AsyncSession = Depends(get_db),
        svc: AuthService = Depends(get_auth_service),
    ) -> TokenPairResponse:
        ip, ua = _client_meta(request)
        user, access, refresh, expires_in = await svc.register(
            session,
            email=body.email,
            password=body.password,
            first_name=body.first_name,
            last_name=body.last_name,
            ip_address=ip,
            user_agent=ua,
        )
        return TokenPairResponse(
            access_token=access,
            refresh_token=refresh,
            expires_in=expires_in,
            user=UserAuthResponse.model_validate(user),
        )

    @router.post("/login", response_model=TokenPairResponse)
    async def login(
        body: LoginRequest,
        request: Request,
        session: AsyncSession = Depends(get_db),
        svc: AuthService = Depends(get_auth_service),
    ) -> TokenPairResponse:
        ip, ua = _client_meta(request)
        user, access, refresh, expires_in = await svc.login(
            session,
            email=body.email,
            password=body.password,
            ip_address=ip,
            user_agent=ua,
        )
        return TokenPairResponse(
            access_token=access,
            refresh_token=refresh,
            expires_in=expires_in,
            user=UserAuthResponse.model_validate(user),
        )

    @router.post("/refresh", response_model=TokenPairResponse)
    async def refresh(
        body: RefreshRequest,
        request: Request,
        session: AsyncSession = Depends(get_db),
        svc: AuthService = Depends(get_auth_service),
    ) -> TokenPairResponse:
        ip, ua = _client_meta(request)
        user, access, new_refresh, expires_in = await svc.refresh(
            session,
            raw_refresh_token=body.refresh_token,
            ip_address=ip,
            user_agent=ua,
        )
        return TokenPairResponse(
            access_token=access,
            refresh_token=new_refresh,
            expires_in=expires_in,
            user=UserAuthResponse.model_validate(user),
        )

    @router.post("/logout", response_model=MessageResponse)
    async def logout(
        body: LogoutRequest | None = None,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_db),
        svc: AuthService = Depends(get_auth_service),
    ) -> MessageResponse:
        await svc.logout(
            session,
            user_id=uuid.UUID(current_user.user_id),
            raw_refresh_token=body.refresh_token if body else None,
        )
        return MessageResponse(message="Logged out successfully.")

    @router.post("/forgot-password", response_model=MessageResponse, status_code=status.HTTP_202_ACCEPTED)
    async def forgot_password(
        body: ForgotPasswordRequest,
        session: AsyncSession = Depends(get_db),
        svc: AuthService = Depends(get_auth_service),
    ) -> MessageResponse:
        dev_token = await svc.forgot_password(session, email=body.email)
        return MessageResponse(
            message="If an active account matches that email, password reset instructions have been sent.",
            reset_token=dev_token,
        )

    @router.post("/reset-password", response_model=MessageResponse)
    async def reset_password(
        body: ResetPasswordRequest,
        session: AsyncSession = Depends(get_db),
        svc: AuthService = Depends(get_auth_service),
    ) -> MessageResponse:
        await svc.reset_password(session, raw_token=body.token, new_password=body.new_password)
        return MessageResponse(message="Password has been reset successfully.")

    @router.get("/me", response_model=UserAuthResponse)
    async def me(
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_db),
    ) -> UserAuthResponse:
        user = await session.get(UserAuth, uuid.UUID(current_user.user_id))
        if user is None:
            raise NotFoundError("Account not found.")
        return UserAuthResponse.model_validate(user)

    @router.patch("/users/{user_id}/status", response_model=UserAuthResponse)
    async def update_account_status(
        user_id: uuid.UUID,
        body: AccountStatusUpdateRequest,
        _admin: TokenClaims = Depends(require_admin),
        session: AsyncSession = Depends(get_db),
        svc: AuthService = Depends(get_auth_service),
    ) -> UserAuthResponse:
        user = await svc.set_account_status(session, target_user_id=user_id, is_active=body.is_active)
        return UserAuthResponse.model_validate(user)

    return router
