-- =============================================================================
-- Schema: auth_db (Owned by auth_migrator)
-- Service: auth-service (:8001)
-- =============================================================================

\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS users_auth (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email                 VARCHAR(255) NOT NULL,
    password_hash         TEXT NOT NULL,
    role                  VARCHAR(32) NOT NULL DEFAULT 'customer'
                          CHECK (role IN ('customer', 'admin')),
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,
    is_verified           BOOLEAN NOT NULL DEFAULT FALSE,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
    locked_until          TIMESTAMPTZ,
    last_login_at         TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Case-insensitive unique email constraint
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_auth_email_lower
    ON users_auth (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_auth_role
    ON users_auth (role);

DROP TRIGGER IF EXISTS trg_users_auth_updated_at ON users_auth;
CREATE TRIGGER trg_users_auth_updated_at
    BEFORE UPDATE ON users_auth
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users_auth(id) ON DELETE CASCADE,
    family_id      UUID NOT NULL,
    token_hash     VARCHAR(64) NOT NULL UNIQUE,
    expires_at     TIMESTAMPTZ NOT NULL,
    revoked_at     TIMESTAMPTZ,
    replaced_by_id UUID,
    ip_address     VARCHAR(64),
    user_agent     TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id ON refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON refresh_tokens (expires_at);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users_auth(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_user_id ON password_reset_tokens (user_id);

CREATE TABLE IF NOT EXISTS login_audit_logs (
    id             BIGSERIAL PRIMARY KEY,
    user_id        UUID,
    email          VARCHAR(255) NOT NULL,
    event_type     VARCHAR(64) NOT NULL,
    success        BOOLEAN NOT NULL,
    ip_address     VARCHAR(64),
    user_agent     TEXT,
    correlation_id VARCHAR(64),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_login_audit_email_created ON login_audit_logs (LOWER(email), created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_audit_user_created  ON login_audit_logs (user_id, created_at DESC);
