-- =============================================================================
-- Schema: inventory_db (Owned by inventory_migrator)
-- Service: inventory-service (:8006)
-- =============================================================================

\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS inventory_items (
    product_id        UUID PRIMARY KEY,
    sku               VARCHAR(64) NOT NULL UNIQUE,
    quantity_on_hand  INTEGER NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
    quantity_reserved INTEGER NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
    reorder_threshold INTEGER NOT NULL DEFAULT 10 CHECK (reorder_threshold >= 0),
    version           INTEGER NOT NULL DEFAULT 1,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_inventory_reserved_le_on_hand CHECK (quantity_reserved <= quantity_on_hand)
);

CREATE INDEX IF NOT EXISTS idx_inventory_low_stock
    ON inventory_items ((quantity_on_hand - quantity_reserved), reorder_threshold);

DROP TRIGGER IF EXISTS trg_inventory_items_updated_at ON inventory_items;
CREATE TRIGGER trg_inventory_items_updated_at
    BEFORE UPDATE ON inventory_items
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS inventory_reservations (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id   UUID NOT NULL,
    product_id UUID NOT NULL REFERENCES inventory_items(product_id) ON DELETE RESTRICT,
    quantity   INTEGER NOT NULL CHECK (quantity > 0),
    status     VARCHAR(24) NOT NULL DEFAULT 'RESERVED'
               CHECK (status IN ('RESERVED', 'COMMITTED', 'RELEASED', 'EXPIRED')),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_inventory_res_order_product UNIQUE (order_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_res_order_id ON inventory_reservations (order_id);
CREATE INDEX IF NOT EXISTS idx_inventory_res_active_exp
    ON inventory_reservations (expires_at)
    WHERE status = 'RESERVED';

DROP TRIGGER IF EXISTS trg_inventory_reservations_updated_at ON inventory_reservations;
CREATE TRIGGER trg_inventory_reservations_updated_at
    BEFORE UPDATE ON inventory_reservations
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS inventory_audit_log (
    id             BIGSERIAL PRIMARY KEY,
    product_id     UUID NOT NULL,
    order_id       UUID,
    action         VARCHAR(32) NOT NULL,
    delta_on_hand  INTEGER NOT NULL DEFAULT 0,
    delta_reserved INTEGER NOT NULL DEFAULT 0,
    actor          VARCHAR(120),
    reason         TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_audit_product_created
    ON inventory_audit_log (product_id, created_at DESC);
