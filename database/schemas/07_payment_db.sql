-- =============================================================================
-- Schema: payment_db (Owned by payment_migrator)
-- Service: payment-service (:8007)
-- =============================================================================
-- SECURITY: Never store raw PAN/card numbers, CVVs, or bank account credentials.
-- Only tokenized mock gateway metadata (card_brand, card_last4) is permitted.
-- =============================================================================

\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS payments (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id              UUID NOT NULL,
    user_id               UUID NOT NULL,
    idempotency_key       VARCHAR(128) NOT NULL UNIQUE,
    amount_cents          BIGINT NOT NULL CHECK (amount_cents > 0),
    currency              VARCHAR(3) NOT NULL DEFAULT 'USD',
    provider              VARCHAR(32) NOT NULL DEFAULT 'mock_gateway',
    payment_method        VARCHAR(32) NOT NULL DEFAULT 'mock_card',
    card_brand            VARCHAR(24),
    card_last4            VARCHAR(4),
    provider_reference    VARCHAR(128) UNIQUE,
    status                VARCHAR(24) NOT NULL DEFAULT 'PENDING'
                          CHECK (status IN (
                              'PENDING',
                              'CONFIRMED',
                              'FAILED',
                              'REFUNDED',
                              'PARTIALLY_REFUNDED'
                          )),
    failure_code          VARCHAR(64),
    failure_message       TEXT,
    refunded_amount_cents BIGINT NOT NULL DEFAULT 0
                          CHECK (refunded_amount_cents >= 0 AND refunded_amount_cents <= amount_cents),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments (order_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_id  ON payments (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_payments_updated_at ON payments;
CREATE TRIGGER trg_payments_updated_at
    BEFORE UPDATE ON payments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS payment_events (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id       UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    from_status      VARCHAR(24),
    to_status        VARCHAR(24) NOT NULL,
    provider_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_events_payment_id
    ON payment_events (payment_id, created_at ASC);

CREATE TABLE IF NOT EXISTS outbox_events (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    aggregate_type VARCHAR(64) NOT NULL,
    aggregate_id   UUID NOT NULL,
    event_type     VARCHAR(100) NOT NULL,
    routing_key    VARCHAR(120) NOT NULL,
    payload        JSONB NOT NULL,
    correlation_id VARCHAR(64),
    attempts       INTEGER NOT NULL DEFAULT 0,
    last_error     TEXT,
    published_at   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_outbox_unpublished
    ON outbox_events (created_at ASC)
    WHERE published_at IS NULL;
