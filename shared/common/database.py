"""SQLAlchemy 2.x async engine & session management with PgBouncer transaction-pooling support."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import StaticPool


class Base(DeclarativeBase):
    """Base SQLAlchemy 2.x declarative class for service-local ORM models."""


def _normalize_async_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


def build_async_engine(
    url: str,
    *,
    pool_size: int = 10,
    max_overflow: int = 10,
    pool_recycle: int = 1800,
    echo: bool = False,
) -> AsyncEngine:
    normalized = _normalize_async_url(url)
    kwargs: dict[str, Any] = {"echo": echo}

    if normalized.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if ":memory:" in normalized:
            kwargs["poolclass"] = StaticPool
    else:
        # PgBouncer transaction pooling requires disabling server-side prepared statements.
        kwargs["pool_pre_ping"] = True
        kwargs["pool_size"] = pool_size
        kwargs["max_overflow"] = max_overflow
        kwargs["pool_recycle"] = pool_recycle
        if "+psycopg" in normalized:
            kwargs["connect_args"] = {"prepare_threshold": None}
        elif "+asyncpg" in normalized:
            kwargs["connect_args"] = {"statement_cache_size": 0}

    return create_async_engine(normalized, **kwargs)


class DatabaseManager:
    """Manages Primary (RW) and optional Read Replica (RO) async engines for one service."""

    def __init__(
        self,
        write_url: str,
        read_url: str | None = None,
        *,
        pool_size: int = 10,
        max_overflow: int = 10,
        pool_recycle: int = 1800,
        echo: bool = False,
    ) -> None:
        self.write_engine = build_async_engine(
            write_url,
            pool_size=pool_size,
            max_overflow=max_overflow,
            pool_recycle=pool_recycle,
            echo=echo,
        )
        self.read_engine = (
            build_async_engine(
                read_url,
                pool_size=pool_size,
                max_overflow=max_overflow,
                pool_recycle=pool_recycle,
                echo=echo,
            )
            if read_url and read_url != write_url
            else self.write_engine
        )
        self.write_session_factory = async_sessionmaker(
            self.write_engine, class_=AsyncSession, expire_on_commit=False
        )
        self.read_session_factory = async_sessionmaker(
            self.read_engine, class_=AsyncSession, expire_on_commit=False
        )

    async def get_write_session(self) -> AsyncIterator[AsyncSession]:
        async with self.write_session_factory() as session:
            yield session

    async def get_read_session(self) -> AsyncIterator[AsyncSession]:
        async with self.read_session_factory() as session:
            yield session

    async def check_health(self) -> bool:
        try:
            async with self.write_engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
            return True
        except Exception:
            return False

    async def dispose(self) -> None:
        await self.write_engine.dispose()
        if self.read_engine is not self.write_engine:
            await self.read_engine.dispose()
