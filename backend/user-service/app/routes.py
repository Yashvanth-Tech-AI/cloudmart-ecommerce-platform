"""HTTP API routes for User Service (profiles & shipping addresses)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ecommerce_shared.common.errors import ForbiddenError, NotFoundError
from ecommerce_shared.security.jwt import TokenClaims

from .models import Address, UserProfile
from .schemas import (
    AddressCreateRequest,
    AddressResponse,
    AddressUpdateRequest,
    ProfileUpdateRequest,
    UserProfileResponse,
)


async def _ensure_profile(session: AsyncSession, claims: TokenClaims) -> UserProfile:
    uid = uuid.UUID(claims.user_id)
    profile = await session.get(UserProfile, uid)
    if profile is None:
        profile = UserProfile(user_id=uid, email=claims.email.lower())
        session.add(profile)
        await session.commit()
        await session.refresh(profile)
    if profile.is_deleted:
        raise NotFoundError("User profile has been deleted.")
    return profile


def _assert_owner_or_admin(claims: TokenClaims, target_user_id: uuid.UUID) -> None:
    if claims.role != "admin" and claims.user_id != str(target_user_id):
        raise ForbiddenError("You can only access or modify your own user profile.")


def build_user_router(*, get_write_db, get_current_user) -> APIRouter:
    router = APIRouter(tags=["Users & Addresses"])

    # IMPORTANT: Static paths (/me, /addresses) MUST be registered BEFORE /{user_id}
    @router.get("/me", response_model=UserProfileResponse)
    async def get_my_profile(
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> UserProfileResponse:
        profile = await _ensure_profile(session, current_user)
        return UserProfileResponse.model_validate(profile)

    @router.post("/addresses", response_model=AddressResponse, status_code=status.HTTP_201_CREATED)
    async def create_address(
        body: AddressCreateRequest,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> AddressResponse:
        profile = await _ensure_profile(session, current_user)
        existing_count = len(
            (await session.scalars(select(Address).where(Address.user_id == profile.user_id))).all()
        )
        make_default = body.is_default or (existing_count == 0)
        if make_default:
            await session.execute(
                update(Address)
                .where(Address.user_id == profile.user_id, Address.is_default.is_(True))
                .values(is_default=False)
            )
        addr = Address(
            user_id=profile.user_id,
            label=body.label,
            full_name=body.full_name,
            phone=body.phone,
            line1=body.line1,
            line2=body.line2,
            city=body.city,
            state=body.state,
            postal_code=body.postal_code,
            country=body.country.upper(),
            is_default=make_default,
        )
        session.add(addr)
        await session.commit()
        await session.refresh(addr)
        return AddressResponse.model_validate(addr)

    @router.get("/addresses", response_model=list[AddressResponse])
    async def list_addresses(
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> list[AddressResponse]:
        profile = await _ensure_profile(session, current_user)
        rows = (
            await session.scalars(
                select(Address)
                .where(Address.user_id == profile.user_id)
                .order_by(Address.is_default.desc(), Address.created_at.desc())
            )
        ).all()
        return [AddressResponse.model_validate(r) for r in rows]

    @router.put("/addresses/{address_id}", response_model=AddressResponse)
    async def update_address(
        address_id: uuid.UUID,
        body: AddressUpdateRequest,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> AddressResponse:
        addr = await session.get(Address, address_id)
        if addr is None:
            raise NotFoundError("Address not found.")
        _assert_owner_or_admin(current_user, addr.user_id)

        updates = body.model_dump(exclude_unset=True)
        if updates.get("is_default") is True:
            await session.execute(
                update(Address)
                .where(
                    Address.user_id == addr.user_id,
                    Address.id != addr.id,
                    Address.is_default.is_(True),
                )
                .values(is_default=False)
            )
        if "country" in updates and updates["country"]:
            updates["country"] = updates["country"].upper()

        for field, value in updates.items():
            setattr(addr, field, value)

        await session.commit()
        await session.refresh(addr)
        return AddressResponse.model_validate(addr)

    @router.delete("/addresses/{address_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_address(
        address_id: uuid.UUID,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> Response:
        addr = await session.get(Address, address_id)
        if addr is None:
            raise NotFoundError("Address not found.")
        _assert_owner_or_admin(current_user, addr.user_id)
        await session.delete(addr)
        await session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.get("/{user_id}", response_model=UserProfileResponse)
    async def get_user_by_id(
        user_id: uuid.UUID,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> UserProfileResponse:
        _assert_owner_or_admin(current_user, user_id)
        profile = await session.get(UserProfile, user_id)
        if profile is None or profile.is_deleted:
            raise NotFoundError("User profile not found.")
        return UserProfileResponse.model_validate(profile)

    @router.put("/{user_id}", response_model=UserProfileResponse)
    async def update_user_profile(
        user_id: uuid.UUID,
        body: ProfileUpdateRequest,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> UserProfileResponse:
        _assert_owner_or_admin(current_user, user_id)
        profile = await session.get(UserProfile, user_id)
        if profile is None and str(user_id) == current_user.user_id:
            profile = await _ensure_profile(session, current_user)
        if profile is None or profile.is_deleted:
            raise NotFoundError("User profile not found.")

        for field, value in body.model_dump(exclude_unset=True).items():
            setattr(profile, field, value)

        await session.commit()
        await session.refresh(profile)
        return UserProfileResponse.model_validate(profile)

    @router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_user_profile(
        user_id: uuid.UUID,
        current_user: TokenClaims = Depends(get_current_user),
        session: AsyncSession = Depends(get_write_db),
    ) -> Response:
        _assert_owner_or_admin(current_user, user_id)
        profile = await session.get(UserProfile, user_id)
        if profile is None or profile.is_deleted:
            raise NotFoundError("User profile not found.")
        profile.is_deleted = True
        await session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router
