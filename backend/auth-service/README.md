# Auth Service (`:8001`)

Independent FastAPI microservice owning user identity, Argon2id password hashing, RS256 JWT issuance, refresh token rotation with reuse detection, brute-force lockout, password reset workflow, and role-based access control.

## Endpoints
- `POST /api/auth/register` (alias `/auth/register`)
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `POST /api/auth/refresh`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `GET /api/auth/me`
- `PATCH /api/auth/users/{user_id}/status` (Admin)
- `GET /health`, `/health/live`, `/health/ready`, `/metrics`, `/docs`

## EC2 Deployment
- Host Role: `App EC2 - Auth` (`ecommerce-auth` OS user)
- Directory: `/opt/ecommerce/auth-service`
- systemd Unit: `ecommerce-auth.service`
- Migrations: `DATABASE_MIGRATION_URL=... alembic upgrade head`
