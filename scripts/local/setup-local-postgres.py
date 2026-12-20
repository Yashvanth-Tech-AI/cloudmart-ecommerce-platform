#!/usr/bin/env python3
"""Bootstrap all 8 PostgreSQL databases, least-privilege roles, schemas, seeds,
RS256 JWT keys, and local .env files against a local PostgreSQL instance.

Reads local PostgreSQL superuser credentials strictly from environment variables:
  PGHOST (default: 127.0.0.1)
  PGPORT (default: 5432)
  PGUSER (default: postgres)
  PGPASSWORD (required)
  SEED_ADMIN_PASSWORD (default: AdminPass!2026)
  SEED_CUSTOMER_PASSWORD (default: CustomerPass!2026)
"""

from __future__ import annotations

import os
import pathlib
import secrets
import subprocess
import sys

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
DB_DIR = REPO_ROOT / "database"
SECRETS_DIR = REPO_ROOT / "secrets"

SERVICES = [
    ("auth", "auth-service", 8001),
    ("user", "user-service", 8002),
    ("product", "product-service", 8003),
    ("cart", "cart-service", 8004),
    ("order", "order-service", 8005),
    ("inventory", "inventory-service", 8006),
    ("payment", "payment-service", 8007),
    ("notification", "notification-service", 8008),
]


def find_psql() -> str:
    candidates = [
        r"C:\Program Files\PostgreSQL\17\bin\psql.exe",
        r"C:\Program Files\PostgreSQL\18\bin\psql.exe",
        r"C:\Program Files\PostgreSQL\16\bin\psql.exe",
        "psql",
    ]
    for c in candidates:
        if c == "psql" or pathlib.Path(c).exists():
            return c
    raise RuntimeError("psql executable not found.")


def gen_pass() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    return "".join(secrets.choice(alphabet) for _ in range(24))


def run_psql(
    psql: str,
    *,
    host: str,
    port: str,
    user: str,
    password: str,
    dbname: str,
    sql_file: pathlib.Path | None = None,
    command: str | None = None,
    variables: dict[str, str] | None = None,
    check: bool = True,
) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env["PGPASSWORD"] = password
    cmd = [psql, "-w", "-h", host, "-p", port, "-U", user, "-d", dbname, "-v", "ON_ERROR_STOP=1"]
    for k, v in (variables or {}).items():
        cmd.extend(["-v", f"{k}={v}"])
    if sql_file is not None:
        cmd.extend(["-f", str(sql_file)])
    if command is not None:
        cmd.extend(["-c", command])
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True, check=False)
    if check and proc.returncode != 0:
        print(f"PSQL ERROR (db={dbname}, user={user}, file={sql_file}):\n{proc.stderr}\n{proc.stdout}", file=sys.stderr)
        raise subprocess.CalledProcessError(proc.returncode, cmd, output=proc.stdout, stderr=proc.stderr)
    return proc


def main() -> int:
    host = os.environ.get("PGHOST", "127.0.0.1")
    port = os.environ.get("PGPORT", "5432")
    pguser = os.environ.get("PGUSER", "postgres")
    pgpassword = os.environ.get("PGPASSWORD", "")
    admin_pass = os.environ.get("SEED_ADMIN_PASSWORD", "AdminPass!2026")
    customer_pass = os.environ.get("SEED_CUSTOMER_PASSWORD", "CustomerPass!2026")

    if not pgpassword:
        print("ERROR: Set PGPASSWORD environment variable for local PostgreSQL superuser.", file=sys.stderr)
        return 1

    psql = find_psql()
    print(f"[1/7] Verifying local PostgreSQL connection at {host}:{port} via {psql}...")
    ver = run_psql(psql, host=host, port=port, user=pguser, password=pgpassword, dbname="postgres", command="SELECT version();")
    print("      Connected:", ver.stdout.strip().splitlines()[2].strip() if len(ver.stdout.splitlines()) >= 3 else "OK")

    # Generate strong role passwords
    role_vars: dict[str, str] = {
        "replicator_pass": gen_pass(),
        "pg_exporter_pass": gen_pass(),
        "pgbouncer_auth_pass": gen_pass(),
    }
    for svc, _, _ in SERVICES:
        role_vars[f"{svc}_migrator_pass"] = gen_pass()
        role_vars[f"{svc}_rw_pass"] = gen_pass()
        role_vars[f"{svc}_ro_pass"] = gen_pass()

    print("[2/7] Creating 24 least-privilege service roles + 3 infra roles + 8 isolated databases...")
    run_psql(
        psql,
        host=host,
        port=port,
        user=pguser,
        password=pgpassword,
        dbname="postgres",
        sql_file=DB_DIR / "roles" / "01_create_roles_and_databases.sql",
        variables=role_vars,
    )

    print("[3/7] Installing PgBouncer SCRAM auth_query helper & locking down per-DB schema privileges...")
    run_psql(
        psql,
        host=host,
        port=port,
        user=pguser,
        password=pgpassword,
        dbname="postgres",
        sql_file=DB_DIR / "roles" / "03_pgbouncer_auth_lookup.sql",
    )
    for svc, _, _ in SERVICES:
        run_psql(
            psql,
            host=host,
            port=port,
            user=pguser,
            password=pgpassword,
            dbname=f"{svc}_db",
            sql_file=DB_DIR / "roles" / "02_grant_service_privileges.sql",
            variables={
                "migrator_role": f"{svc}_migrator",
                "rw_role": f"{svc}_rw",
                "ro_role": f"{svc}_ro",
            },
        )

    print("[4/7] Applying all 8 PostgreSQL schemas using each service's dedicated <svc>_migrator role...")
    for idx, (svc, _, _) in enumerate(SERVICES, start=1):
        schema_file = DB_DIR / "schemas" / f"{idx:02d}_{svc}_db.sql"
        run_psql(
            psql,
            host=host,
            port=port,
            user=f"{svc}_migrator",
            password=role_vars[f"{svc}_migrator_pass"],
            dbname=f"{svc}_db",
            sql_file=schema_file,
        )
        print(f"      Applied {schema_file.name} -> {svc}_db")

    print("[5/7] Seeding product_db, inventory_db, auth_db, and user_db...")
    run_psql(
        psql,
        host=host,
        port=port,
        user="product_rw",
        password=role_vars["product_rw_pass"],
        dbname="product_db",
        sql_file=DB_DIR / "seed" / "01_seed_products.sql",
    )
    run_psql(
        psql,
        host=host,
        port=port,
        user="product_rw",
        password=role_vars["product_rw_pass"],
        dbname="product_db",
        sql_file=DB_DIR / "seed" / "03_seed_more_electronics_products.sql",
    )
    run_psql(
        psql,
        host=host,
        port=port,
        user="inventory_rw",
        password=role_vars["inventory_rw_pass"],
        dbname="inventory_db",
        sql_file=DB_DIR / "seed" / "02_seed_inventory.sql",
    )
    run_psql(
        psql,
        host=host,
        port=port,
        user="inventory_rw",
        password=role_vars["inventory_rw_pass"],
        dbname="inventory_db",
        sql_file=DB_DIR / "seed" / "04_seed_more_electronics_inventory.sql",
    )

    seed_env = os.environ.copy()
    seed_env["AUTH_DB_URL"] = f"postgresql://auth_rw:{role_vars['auth_rw_pass']}@{host}:{port}/auth_db"
    seed_env["USER_DB_URL"] = f"postgresql://user_rw:{role_vars['user_rw_pass']}@{host}:{port}/user_db"
    seed_env["SEED_ADMIN_EMAIL"] = "admin@cloudmart.example.com"
    seed_env["SEED_ADMIN_PASSWORD"] = admin_pass
    seed_env["SEED_CUSTOMER_EMAIL"] = "customer@cloudmart.example.com"
    seed_env["SEED_CUSTOMER_PASSWORD"] = customer_pass
    subprocess.run([sys.executable, str(DB_DIR / "seed" / "seed_users.py")], env=seed_env, check=True)

    print("[6/7] Generating local RS256 JWT keypair and writing local gitignored .env files...")
    from ecommerce_shared.security.jwt import generate_rsa_keypair

    SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    priv_pem, pub_pem = generate_rsa_keypair()
    priv_path = (SECRETS_DIR / "jwt_private.pem").resolve()
    pub_path = (SECRETS_DIR / "jwt_public.pem").resolve()
    priv_path.write_text(priv_pem, encoding="utf-8")
    pub_path.write_text(pub_pem, encoding="utf-8")

    internal_token = secrets.token_hex(32)

    for svc, svc_dir, svc_port in SERVICES:
        rw_url = f"postgresql+psycopg://{svc}_rw:{role_vars[f'{svc}_rw_pass']}@{host}:{port}/{svc}_db"
        ro_url = f"postgresql+psycopg://{svc}_ro:{role_vars[f'{svc}_ro_pass']}@{host}:{port}/{svc}_db"
        lines = [
            "APP_ENV=development",
            f"SERVICE_NAME={svc_dir}",
            f"SERVICE_PORT={svc_port}",
            "LOG_LEVEL=INFO",
            "LOG_FORMAT=text",
            "CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000",
            f"DATABASE_URL={rw_url}",
            "JWT_ALGORITHM=RS256",
            "JWT_ISSUER=ecommerce-auth-service",
            "JWT_AUDIENCE=ecommerce-platform",
            f"JWT_PUBLIC_KEY_PATH={pub_path.as_posix()}",
            f"INTERNAL_SERVICE_TOKEN={internal_token}",
        ]
        if svc in {"auth", "user", "product", "order"}:
            lines.append(f"DATABASE_READ_URL={ro_url}")
        if svc == "auth":
            lines.append(f"JWT_PRIVATE_KEY_PATH={priv_path.as_posix()}")
            lines.append("EXPOSE_RESET_TOKEN_IN_DEV=true")
        if svc == "cart":
            lines.append("PRODUCT_SERVICE_URL=http://127.0.0.1:8003/api/products")
            lines.append("INVENTORY_SERVICE_URL=http://127.0.0.1:8006/api/inventory")
        if svc == "order":
            lines.append("USER_SERVICE_URL=http://127.0.0.1:8002/api/users")
            lines.append("PRODUCT_SERVICE_URL=http://127.0.0.1:8003/api/products")
            lines.append("CART_SERVICE_URL=http://127.0.0.1:8004/api/cart")
            lines.append("INVENTORY_SERVICE_URL=http://127.0.0.1:8006/api/inventory")
            lines.append("PAYMENT_SERVICE_URL=http://127.0.0.1:8007/api/payments")
        if svc == "notification":
            lines.append("EMAIL_PROVIDER=log")

        (REPO_ROOT / "backend" / svc_dir / ".env").write_text("\n".join(lines) + "\n", encoding="utf-8")

    frontend_env = [
        "INTERNAL_API_BASE_URL=http://127.0.0.1:8001",
        "FRONTEND_PUBLIC_URL=http://localhost:3000",
        "COOKIE_SECURE=false",
        "COOKIE_SAME_SITE=lax",
        "AUTH_SERVICE_ORIGIN=http://127.0.0.1:8001",
        "USER_SERVICE_ORIGIN=http://127.0.0.1:8002",
        "PRODUCT_SERVICE_ORIGIN=http://127.0.0.1:8003",
        "CART_SERVICE_ORIGIN=http://127.0.0.1:8004",
        "ORDER_SERVICE_ORIGIN=http://127.0.0.1:8005",
        "INVENTORY_SERVICE_ORIGIN=http://127.0.0.1:8006",
        "PAYMENT_SERVICE_ORIGIN=http://127.0.0.1:8007",
        "NOTIFICATION_SERVICE_ORIGIN=http://127.0.0.1:8008",
    ]
    (REPO_ROOT / "frontend" / ".env.local").write_text("\n".join(frontend_env) + "\n", encoding="utf-8")

    print("[7/7] Verifying least-privilege RBAC isolation on local PostgreSQL...")
    cross = run_psql(
        psql,
        host=host,
        port=port,
        user="product_rw",
        password=role_vars["product_rw_pass"],
        dbname="auth_db",
        command="SELECT 1;",
        check=False,
    )
    assert cross.returncode != 0, "RBAC FAIL: product_rw was allowed to connect to auth_db!"
    ro_ins = run_psql(
        psql,
        host=host,
        port=port,
        user="product_ro",
        password=role_vars["product_ro_pass"],
        dbname="product_db",
        command="INSERT INTO categories (name, slug) VALUES ('bad', 'bad');",
        check=False,
    )
    assert ro_ins.returncode != 0, "RBAC FAIL: product_ro was allowed to INSERT!"
    rw_ddl = run_psql(
        psql,
        host=host,
        port=port,
        user="product_rw",
        password=role_vars["product_rw_pass"],
        dbname="product_db",
        command="CREATE TABLE illegal_ddl (id int);",
        check=False,
    )
    assert rw_ddl.returncode != 0, "RBAC FAIL: product_rw was allowed to run DDL!"
    print("      RBAC checks PASSED (cross-DB denied, RO write denied, RW DDL denied)!")
    print("\nLocal PostgreSQL bootstrap COMPLETE!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
