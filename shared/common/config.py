"""Base configuration shared across all FastAPI microservices."""

from __future__ import annotations

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class BaseServiceSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: str = Field(default="development")
    service_name: str = Field(default="ecommerce-service")
    service_version: str = Field(default="1.0.0")
    service_port: int = Field(default=8000)

    log_level: str = Field(default="INFO")
    log_format: str = Field(default="json")

    cors_allowed_origins: str = Field(default="http://localhost:3000")
    max_request_body_bytes: int = Field(default=2 * 1024 * 1024)  # 2 MiB default

    # Database
    database_url: str = Field(default="sqlite+aiosqlite:///./dev.db")
    database_read_url: str | None = Field(default=None)
    db_pool_size: int = Field(default=10)
    db_max_overflow: int = Field(default=10)
    db_pool_recycle: int = Field(default=1800)
    db_echo: bool = Field(default=False)

    # RS256 JWT Verification (all services hold public key only; auth holds private key)
    jwt_algorithm: str = Field(default="RS256")
    jwt_issuer: str = Field(default="ecommerce-auth-service")
    jwt_audience: str = Field(default="ecommerce-platform")
    jwt_public_key_path: str | None = Field(default=None)
    jwt_public_key_pem: str | None = Field(default=None)

    # Internal service-to-service token
    internal_service_token: str = Field(default="")

    # RabbitMQ
    rabbitmq_url: str | None = Field(default=None)
    rabbitmq_exchange: str = Field(default="ecommerce.events")
    rabbitmq_prefetch_count: int = Field(default=10)

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_allowed_origins.split(",") if o.strip()]
