-- =============================================================================
-- Schema: order_db (Owned by order_migrator)
-- Service: order-service (:8005)
-- =============================================================================

\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS orders (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number     VARCHAR(32) NOT NULL UNIQUE,
    user_id          UUID NOT NULL,
    user_email       VARCHAR(255) NOT NULL,
    status           VARCHAR(32) NOT NULL DEFAULT 'PENDING_INVENTORY'
                     CHECK (status IN (
                         'PENDING_INVENTORY',
                         'PENDING_PAYMENT',
                         'CONFIRMED',
                         'PROCESSING',
                         'SHIPPED',
                         'DELIVERED',
                         'CANCELLED',
                         'PAYMENT_FAILED',
                         'FAILED'
                     )),
    currency         VARCHAR(3) NOT NULL DEFAULT 'USD',
    subtotal_cents   BIGINT NOT NULL CHECK (subtotal_cents >= 0),
    tax_cents        BIGINT NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
    shipping_cents   BIGINT NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
    total_cents      BIGINT NOT NULL CHECK (total_cents >= 0),
    shipping_address JSONB NOT NULL,
    payment_id       UUID,
    payment_status   VARCHAR(32),
    reservation_id   UUID,
    tracking_number  VARCHAR(120),
    notes            TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status       ON orders (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON orders;
CREATE TRIGGER trg_orders_updated_at
    BEFORE UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS order_items (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id         UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id       UUID NOT NULL,
    product_sku      VARCHAR(64) NOT NULL,
    product_name     VARCHAR(255) NOT NULL,
    image_url        TEXT,
    unit_price_cents BIGINT NOT NULL CHECK (unit_price_cents >= 0),
    quantity         INTEGER NOT NULL CHECK (quantity > 0),
    line_total_cents BIGINT NOT NULL CHECK (line_total_cents >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items (order_id);

CREATE TABLE IF NOT EXISTS order_status_history (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status VARCHAR(32),
    to_status   VARCHAR(32) NOT NULL,
    reason      TEXT,
    changed_by  VARCHAR(100),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_id
    ON order_status_history (order_id, created_at ASC);

CREATE TABLE IF NOT EXISTS idempotency_keys (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    request_hash    VARCHAR(64) NOT NULL,
    response_status INTEGER,
    response_body   JSONB,
    order_id        UUID REFERENCES orders(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
    CONSTRAINT uq_order_idempotency_user_key UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_order_idempotency_expires ON idempotency_keys (expires_at);

-- Transactional Outbox for reliable RabbitMQ event publishing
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

CREATE INDEX IF NOT EXISTS idx_order_outbox_unpublished
    ON outbox_events (created_at ASC)
    WHERE published_at IS NULL;
