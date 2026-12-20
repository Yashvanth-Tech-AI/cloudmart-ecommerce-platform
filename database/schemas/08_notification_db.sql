-- =============================================================================
-- Schema: notification_db (Owned by notification_migrator)
-- Service: notification-service (:8008)
-- =============================================================================

\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS notifications (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id       UUID,
    channel        VARCHAR(24) NOT NULL DEFAULT 'email'
                   CHECK (channel IN ('email', 'webhook', 'system')),
    recipient      VARCHAR(255) NOT NULL,
    subject        VARCHAR(255) NOT NULL,
    template_name  VARCHAR(80) NOT NULL,
    body_text      TEXT NOT NULL,
    body_html      TEXT,
    status         VARCHAR(24) NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
    attempts       INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_error     TEXT,
    correlation_id VARCHAR(64),
    metadata       JSONB NOT NULL DEFAULT '{}'::jsonb,
    sent_at        TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
    ON notifications (recipient, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_status_created
    ON notifications (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_event_id
    ON notifications (event_id);

DROP TRIGGER IF EXISTS trg_notifications_updated_at ON notifications;
CREATE TRIGGER trg_notifications_updated_at
    BEFORE UPDATE ON notifications
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Idempotent RabbitMQ event deduplication table
CREATE TABLE IF NOT EXISTS processed_events (
    event_id     UUID PRIMARY KEY,
    event_type   VARCHAR(100) NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
