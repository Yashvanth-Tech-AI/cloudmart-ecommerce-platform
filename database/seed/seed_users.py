#!/usr/bin/env python3
"""Idempotent seed script for initial admin and demo customer accounts.

Uses Argon2id hashing and reads credentials strictly from environment variables
so no plaintext passwords or weak static hashes are committed to Git.

Required environment variables:
  AUTH_DB_URL           - PostgreSQL connection string for auth_db (auth_rw)
  USER_DB_URL           - PostgreSQL connection string for user_db (user_rw)
  SEED_ADMIN_EMAIL      - Default: admin@cloudmart.local
  SEED_ADMIN_PASSWORD   - Required (min 12 chars)
  SEED_CUSTOMER_EMAIL   - Default: customer@cloudmart.local
  SEED_CUSTOMER_PASSWORD- Required (min 12 chars)
"""

from __future__ import annotations

import os
import sys
import uuid

import psycopg
from argon2 import PasswordHasher

ADMIN_ID = uuid.UUID("90000000-0000-4000-8000-000000000001")
CUSTOMER_ID = uuid.UUID("90000000-0000-4000-8000-000000000002")


def _normalize_dsn(url: str) -> str:
    return url.replace("postgresql+psycopg://", "postgresql://", 1)


def main() -> int:
    auth_dsn = os.environ.get("AUTH_DB_URL")
    user_dsn = os.environ.get("USER_DB_URL")
    admin_email = os.environ.get("SEED_ADMIN_EMAIL", "admin@cloudmart.example.com").strip().lower()
    admin_password = os.environ.get("SEED_ADMIN_PASSWORD", "")
    customer_email = os.environ.get("SEED_CUSTOMER_EMAIL", "customer@cloudmart.example.com").strip().lower()
    customer_password = os.environ.get("SEED_CUSTOMER_PASSWORD", "")

    if not auth_dsn or not user_dsn:
        print("ERROR: AUTH_DB_URL and USER_DB_URL must be set.", file=sys.stderr)
        return 1
    if len(admin_password) < 12 or len(customer_password) < 12:
        print(
            "ERROR: SEED_ADMIN_PASSWORD and SEED_CUSTOMER_PASSWORD must each be at least 12 characters.",
            file=sys.stderr,
        )
        return 1

    hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
    admin_hash = hasher.hash(admin_password)
    customer_hash = hasher.hash(customer_password)

    with psycopg.connect(_normalize_dsn(auth_dsn), autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO users_auth (id, email, password_hash, role, is_active, is_verified)
                VALUES (%s, %s, %s, 'admin', TRUE, TRUE)
                ON CONFLICT (id) DO NOTHING
                """,
                (ADMIN_ID, admin_email, admin_hash),
            )
            cur.execute(
                """
                INSERT INTO users_auth (id, email, password_hash, role, is_active, is_verified)
                VALUES (%s, %s, %s, 'customer', TRUE, TRUE)
                ON CONFLICT (id) DO NOTHING
                """,
                (CUSTOMER_ID, customer_email, customer_hash),
            )
        conn.commit()

    with psycopg.connect(_normalize_dsn(user_dsn), autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO user_profiles (user_id, email, first_name, last_name, phone)
                VALUES (%s, %s, 'Platform', 'Admin', '+1-206-555-0100')
                ON CONFLICT (user_id) DO NOTHING
                """,
                (ADMIN_ID, admin_email),
            )
            cur.execute(
                """
                INSERT INTO user_profiles (user_id, email, first_name, last_name, phone)
                VALUES (%s, %s, 'Alex', 'Rivera', '+1-206-555-0199')
                ON CONFLICT (user_id) DO NOTHING
                """,
                (CUSTOMER_ID, customer_email),
            )
            cur.execute(
                """
                INSERT INTO addresses (
                    id, user_id, label, full_name, phone,
                    line1, city, state, postal_code, country, is_default
                ) VALUES (
                    '91000000-0000-4000-8000-000000000001',
                    %s, 'Home', 'Alex Rivera', '+1-206-555-0199',
                    '410 Terry Ave N', 'Seattle', 'WA', '98109', 'US', TRUE
                )
                ON CONFLICT (id) DO NOTHING
                """,
                (CUSTOMER_ID,),
            )
        conn.commit()

    print(f"Seeded admin ({admin_email}) and demo customer ({customer_email}) successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
