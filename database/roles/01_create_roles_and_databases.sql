-- =============================================================================
-- PostgreSQL 16 Least-Privilege Roles & Databases Bootstrap
-- =============================================================================
-- Execute via psql with -v variables supplied by database/scripts/bootstrap-databases.sh.
-- NEVER hardcode real passwords in this file.
-- Requires PostgreSQL 16 with password_encryption = 'scram-sha-256'.
-- =============================================================================

\set ON_ERROR_STOP on
SET password_encryption = 'scram-sha-256';

-- -----------------------------------------------------------------------------
-- 1. Infrastructure & Operations Roles (Non-Application)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'replicator') THEN
        CREATE ROLE replicator WITH LOGIN REPLICATION;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'metrics_exporter') THEN
        CREATE ROLE metrics_exporter WITH LOGIN IN ROLE pg_monitor;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pgbouncer_auth') THEN
        CREATE ROLE pgbouncer_auth WITH LOGIN;
    END IF;
END
$$;

ALTER ROLE replicator        WITH PASSWORD :'replicator_pass';
ALTER ROLE metrics_exporter  WITH PASSWORD :'pg_exporter_pass';
ALTER ROLE pgbouncer_auth    WITH PASSWORD :'pgbouncer_auth_pass';

-- -----------------------------------------------------------------------------
-- 2. Per-Microservice Roles: <svc>_migrator (DDL), <svc>_rw (DML), <svc>_ro (SELECT)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    svc TEXT;
    services TEXT[] := ARRAY[
        'auth', 'user', 'product', 'cart',
        'order', 'inventory', 'payment', 'notification'
    ];
BEGIN
    FOREACH svc IN ARRAY services LOOP
        -- Migrator role: owns tables & runs Alembic migrations (never used at app runtime)
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = svc || '_migrator') THEN
            EXECUTE format('CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', svc || '_migrator');
        END IF;

        -- Read-Write application role: DML only (SELECT, INSERT, UPDATE, DELETE)
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = svc || '_rw') THEN
            EXECUTE format('CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 50', svc || '_rw');
        END IF;

        -- Read-Only application role: SELECT only (used on Read Replicas)
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = svc || '_ro') THEN
            EXECUTE format('CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 50', svc || '_ro');
        END IF;
    END LOOP;
END
$$;

-- Apply SCRAM-SHA-256 passwords from psql variables
ALTER ROLE auth_migrator         WITH PASSWORD :'auth_migrator_pass';
ALTER ROLE auth_rw               WITH PASSWORD :'auth_rw_pass';
ALTER ROLE auth_ro               WITH PASSWORD :'auth_ro_pass';

ALTER ROLE user_migrator         WITH PASSWORD :'user_migrator_pass';
ALTER ROLE user_rw               WITH PASSWORD :'user_rw_pass';
ALTER ROLE user_ro               WITH PASSWORD :'user_ro_pass';

ALTER ROLE product_migrator      WITH PASSWORD :'product_migrator_pass';
ALTER ROLE product_rw            WITH PASSWORD :'product_rw_pass';
ALTER ROLE product_ro            WITH PASSWORD :'product_ro_pass';

ALTER ROLE cart_migrator         WITH PASSWORD :'cart_migrator_pass';
ALTER ROLE cart_rw               WITH PASSWORD :'cart_rw_pass';
ALTER ROLE cart_ro               WITH PASSWORD :'cart_ro_pass';

ALTER ROLE order_migrator        WITH PASSWORD :'order_migrator_pass';
ALTER ROLE order_rw              WITH PASSWORD :'order_rw_pass';
ALTER ROLE order_ro              WITH PASSWORD :'order_ro_pass';

ALTER ROLE inventory_migrator    WITH PASSWORD :'inventory_migrator_pass';
ALTER ROLE inventory_rw          WITH PASSWORD :'inventory_rw_pass';
ALTER ROLE inventory_ro          WITH PASSWORD :'inventory_ro_pass';

ALTER ROLE payment_migrator      WITH PASSWORD :'payment_migrator_pass';
ALTER ROLE payment_rw            WITH PASSWORD :'payment_rw_pass';
ALTER ROLE payment_ro            WITH PASSWORD :'payment_ro_pass';

ALTER ROLE notification_migrator WITH PASSWORD :'notification_migrator_pass';
ALTER ROLE notification_rw       WITH PASSWORD :'notification_rw_pass';
ALTER ROLE notification_ro       WITH PASSWORD :'notification_ro_pass';

-- -----------------------------------------------------------------------------
-- 3. Create 8 Isolated Microservice Databases (Owned by each <svc>_migrator)
-- -----------------------------------------------------------------------------
SELECT 'CREATE DATABASE auth_db OWNER auth_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'auth_db')\gexec

SELECT 'CREATE DATABASE user_db OWNER user_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'user_db')\gexec

SELECT 'CREATE DATABASE product_db OWNER product_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'product_db')\gexec

SELECT 'CREATE DATABASE cart_db OWNER cart_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'cart_db')\gexec

SELECT 'CREATE DATABASE order_db OWNER order_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'order_db')\gexec

SELECT 'CREATE DATABASE inventory_db OWNER inventory_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'inventory_db')\gexec

SELECT 'CREATE DATABASE payment_db OWNER payment_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'payment_db')\gexec

SELECT 'CREATE DATABASE notification_db OWNER notification_migrator ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'notification_db')\gexec

-- -----------------------------------------------------------------------------
-- 4. Lock Down Database CONNECT Privileges (Zero Cross-Service Access)
-- -----------------------------------------------------------------------------
REVOKE ALL ON DATABASE auth_db         FROM PUBLIC;
REVOKE ALL ON DATABASE user_db         FROM PUBLIC;
REVOKE ALL ON DATABASE product_db      FROM PUBLIC;
REVOKE ALL ON DATABASE cart_db         FROM PUBLIC;
REVOKE ALL ON DATABASE order_db        FROM PUBLIC;
REVOKE ALL ON DATABASE inventory_db    FROM PUBLIC;
REVOKE ALL ON DATABASE payment_db      FROM PUBLIC;
REVOKE ALL ON DATABASE notification_db FROM PUBLIC;

GRANT CONNECT, TEMP ON DATABASE auth_db         TO auth_migrator, auth_rw, auth_ro, metrics_exporter;
GRANT CONNECT, TEMP ON DATABASE user_db         TO user_migrator, user_rw, user_ro, metrics_exporter;
GRANT CONNECT, TEMP ON DATABASE product_db      TO product_migrator, product_rw, product_ro, metrics_exporter;
GRANT CONNECT, TEMP ON DATABASE cart_db         TO cart_migrator, cart_rw, cart_ro, metrics_exporter;
GRANT CONNECT, TEMP ON DATABASE order_db        TO order_migrator, order_rw, order_ro, metrics_exporter;
GRANT CONNECT, TEMP ON DATABASE inventory_db    TO inventory_migrator, inventory_rw, inventory_ro, metrics_exporter;
GRANT CONNECT, TEMP ON DATABASE payment_db      TO payment_migrator, payment_rw, payment_ro, metrics_exporter;
GRANT CONNECT, TEMP ON DATABASE notification_db TO notification_migrator, notification_rw, notification_ro, metrics_exporter;

-- PgBouncer auth_query connects to postgres database only
GRANT CONNECT ON DATABASE postgres TO pgbouncer_auth;
