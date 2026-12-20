-- =============================================================================
-- PgBouncer SCRAM-SHA-256 auth_query Function (Installed in postgres database)
-- =============================================================================
-- Allows PgBouncer to authenticate per-service roles against pg_authid
-- dynamically without storing plaintext passwords in userlist.txt.
-- =============================================================================

\set ON_ERROR_STOP on

CREATE SCHEMA IF NOT EXISTS pgbouncer;
REVOKE ALL ON SCHEMA pgbouncer FROM PUBLIC;
GRANT USAGE ON SCHEMA pgbouncer TO pgbouncer_auth;

CREATE OR REPLACE FUNCTION pgbouncer.get_auth(p_usename TEXT)
RETURNS TABLE(username TEXT, password TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    -- Reject superuser login through PgBouncer completely
    RETURN QUERY
    SELECT rolname::TEXT, rolpassword::TEXT
    FROM pg_catalog.pg_authid
    WHERE rolname = p_usename
      AND rolcanlogin = TRUE
      AND rolsuper = FALSE
      AND rolname <> 'replicator'
      AND (rolvaliduntil IS NULL OR rolvaliduntil > NOW());
END;
$$;

REVOKE ALL ON FUNCTION pgbouncer.get_auth(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pgbouncer.get_auth(TEXT) TO pgbouncer_auth;
