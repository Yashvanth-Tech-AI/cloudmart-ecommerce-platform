-- =============================================================================
-- Per-Database Schema Privileges & PgBouncer Auth Lookup Helper
-- =============================================================================
-- Executed by database/scripts/bootstrap-databases.sh inside each database
-- with -v svc=<service_name> and -v db=<db_name>.
-- =============================================================================

\set ON_ERROR_STOP on

-- Ensure pgcrypto extension exists for gen_random_uuid() compatibility
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Lock down public schema: only <svc>_migrator can CREATE objects
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO :"migrator_role";
GRANT USAGE ON SCHEMA public TO :"rw_role", :"ro_role";

-- Grant privileges on any existing objects
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"rw_role";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"rw_role";

GRANT SELECT ON ALL TABLES IN SCHEMA public TO :"ro_role";
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO :"ro_role";

-- Automatically grant least-privilege access on future tables created by <svc>_migrator (Alembic)
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator_role" IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"rw_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator_role" IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO :"rw_role";

ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator_role" IN SCHEMA public
    GRANT SELECT ON TABLES TO :"ro_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"migrator_role" IN SCHEMA public
    GRANT SELECT ON SEQUENCES TO :"ro_role";

-- Explicit safety timeouts on application roles (protects PgBouncer pool)
ALTER ROLE :"rw_role" SET statement_timeout = '15s';
ALTER ROLE :"rw_role" SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE :"ro_role" SET statement_timeout = '15s';
ALTER ROLE :"ro_role" SET default_transaction_read_only = 'on';
