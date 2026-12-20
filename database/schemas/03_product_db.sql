-- =============================================================================
-- Schema: product_db (Owned by product_migrator)
-- Service: product-service (:8003)
-- =============================================================================

\set ON_ERROR_STOP on

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS categories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        VARCHAR(120) NOT NULL UNIQUE,
    slug        VARCHAR(140) NOT NULL UNIQUE,
    description TEXT,
    image_url   TEXT,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_categories_updated_at ON categories;
CREATE TRIGGER trg_categories_updated_at
    BEFORE UPDATE ON categories
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS products (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku                    VARCHAR(64) NOT NULL UNIQUE,
    name                   VARCHAR(255) NOT NULL,
    slug                   VARCHAR(255) NOT NULL UNIQUE,
    short_description      VARCHAR(500),
    description            TEXT NOT NULL DEFAULT '',
    category_id            UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    price_cents            BIGINT NOT NULL CHECK (price_cents >= 0),
    compare_at_price_cents BIGINT CHECK (compare_at_price_cents IS NULL OR compare_at_price_cents >= 0),
    currency               VARCHAR(3) NOT NULL DEFAULT 'USD',
    brand                  VARCHAR(120),
    rating_avg             NUMERIC(3, 2) NOT NULL DEFAULT 0.00 CHECK (rating_avg >= 0 AND rating_avg <= 5),
    rating_count           INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
    is_featured            BOOLEAN NOT NULL DEFAULT FALSE,
    is_active              BOOLEAN NOT NULL DEFAULT TRUE,
    attributes             JSONB NOT NULL DEFAULT '{}'::jsonb,
    search_vector          TSVECTOR GENERATED ALWAYS AS (
        to_tsvector(
            'english',
            COALESCE(name, '') || ' ' ||
            COALESCE(brand, '') || ' ' ||
            COALESCE(short_description, '') || ' ' ||
            COALESCE(description, '')
        )
    ) STORED,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_category_active ON products (category_id, is_active);
CREATE INDEX IF NOT EXISTS idx_products_featured_active ON products (is_featured, is_active) WHERE is_featured = TRUE AND is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_products_price_cents     ON products (price_cents);
CREATE INDEX IF NOT EXISTS idx_products_search_vector   ON products USING GIN (search_vector);

DROP TRIGGER IF EXISTS trg_products_updated_at ON products;
CREATE TRIGGER trg_products_updated_at
    BEFORE UPDATE ON products
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS product_images (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    url        TEXT NOT NULL,
    alt_text   VARCHAR(255),
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_images_product_id ON product_images (product_id, sort_order);
