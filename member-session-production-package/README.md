# Fitness Point Dude member-session production package

This package contains the six reviewed member-session migrations as exact original files, plus an optional single-transaction bundle. No SQL has been executed by package preparation.

## Contents and execution order

Apply only after the prerequisites below are confirmed. Required order:

1. migrations/202612070001_gym_member_sessions.sql
2. migrations/202612070002_gym_member_login_lookup.sql
3. migrations/202612070003_gym_member_session_uncertain_refresh.sql
4. migrations/202612070004_gym_member_session_rotation_ack.sql
5. migrations/202612070005_gym_member_session_dispatch_start.sql
6. migrations/202612070006_gym_member_session_expired_lease_reclaim.sql

APPLY_ALL_TRANSACTION.sql contains those same six files, in that order, inside one BEGIN/COMMIT transaction. It adds only a bundle header, boundary comments, and the transaction wrapper; each original migration’s bytes are embedded unchanged. The migrations contain PL/pgSQL function-body BEGIN blocks; those are not top-level transaction commands. Static inspection found no explicit top-level transaction commands, CREATE INDEX CONCURRENTLY, VACUUM, or CREATE DATABASE. The SQL uses ordinary transactional DDL and is suitable for a single PostgreSQL 17 transaction. If the SQL editor/client does not preserve one transaction, use the six ordered files individually and inspect state after any failure before retrying.

Do not run both the bundle and individual files. Do not blindly rerun partially applied files.

## Prerequisites and preflight

Migration 001 requires the private schema created by 202611230001_gym_admin_scaling.sql. Migration 001 also depends on the member mapping introduced by 202611260001_gym_portal_and_audit.sql. Migration 002 uses the same member-account model. Migrations 003–006 build sequentially on session objects from preceding session migrations.

Previously supplied production inspection reported that the scaling migration was applied and public.gym_members.auth_user_id plus its unique partial index exist. This package preparation did not connect to production or independently recheck those facts. Confirm current state in the intended Supabase project's SQL Editor using read-only queries below.

The existing auth_user_id column is expected to be uuid referencing auth.users(id). The member lookup also relies on phone_e164 (text), status (text), and membership_end (date). The portal migration is a prerequisite for the session store's member/auth-user relationship and active-membership checks. If any query returns an unexpected result, stop and review the database; do not apply the package.

### Read-only preflight queries

Run these in the intended project's Supabase SQL Editor before any migration. These queries inspect catalogs/data only and do not change the database.

A. Required schema and scaling objects:

    SELECT n.nspname AS schema_name
    FROM pg_catalog.pg_namespace AS n
    WHERE n.nspname = 'gym_management_private';

    SELECT p.oid::regprocedure AS function_signature,
           p.prosecdef AS security_definer,
           p.proconfig AS function_settings
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'consume_gym_api_limit',
        'is_gym_admin',
        'gym_admin_dashboard_stats',
          'gym_admin_fee_page',
          'gym_admin_payment_page',
          'gym_admin_attendance_summary'
      )
    ORDER BY p.oid::regprocedure::text;

B. Portal mapping prerequisites and exact types:

    SELECT c.column_name, c.data_type, c.udt_name, c.is_nullable
    FROM information_schema.columns AS c
    WHERE c.table_schema = 'public'
      AND c.table_name = 'gym_members'
      AND c.column_name IN ('id', 'auth_user_id', 'phone_e164', 'status', 'membership_end')
    ORDER BY c.ordinal_position;

    SELECT i.indexname, i.indexdef
    FROM pg_catalog.pg_indexes AS i
    WHERE i.schemaname = 'public'
      AND i.tablename = 'gym_members'
      AND i.indexname = 'gym_members_auth_user_id_unique';

Migration history is advisory and may be absent or incomplete. First check whether the standard Supabase history relation exists:

    SELECT pg_catalog.to_regclass('supabase_migrations.schema_migrations') AS migration_history_relation;

Only if that result is non-NULL, inspect the relevant recorded versions:

    SELECT version, name
    FROM supabase_migrations.schema_migrations
    WHERE version IN (
      '202611230001',
      '202611260001',
      '202612070001',
      '202612070002',
      '202612070003',
      '202612070004',
      '202612070005',
      '202612070006'
    )
    ORDER BY version;

Do not treat a missing history relation or missing history rows alone as proof that objects are absent or migrations are unapplied. Compare history with catalog checks and the recorded deployment evidence.
C. Existing session objects: any result means inspect before applying.

    SELECT n.nspname AS schema_name, c.relname AS object_name, c.relkind
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'gym_management_private'
      AND c.relname = 'gym_member_sessions';

    SELECT p.oid::regprocedure AS function_signature
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname LIKE '%gym_member_session%'
    ORDER BY p.oid::regprocedure::text;

D. Role/schema context:

    SELECT current_user AS current_role,
           current_schema() AS current_schema,
           current_setting('search_path') AS search_path;

For member mapping readiness, inspect duplicate non-null mappings:

    SELECT auth_user_id, count(*) AS member_count
    FROM public.gym_members
    WHERE auth_user_id IS NOT NULL
    GROUP BY auth_user_id
    HAVING count(*) > 1;

Expected: no duplicate rows. Do not proceed if any prerequisite schema, expected column/type, index, or migration state is unexpected. An object already existing does not prove a migration completed correctly.

## Post-deployment verification

After applying the six migrations, these catalog-only checks verify the private table, RLS, key columns, and RPC security. They do not inspect or reveal session tokens.

Table, RLS, and columns:

    SELECT n.nspname AS schema_name, c.relname AS table_name,
           c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'gym_management_private'
      AND c.relname = 'gym_member_sessions'
      AND c.relkind = 'r';

    SELECT c.column_name, c.data_type, c.udt_name, c.is_nullable
    FROM information_schema.columns AS c
    WHERE c.table_schema = 'gym_management_private'
      AND c.table_name = 'gym_member_sessions'
    ORDER BY c.ordinal_position;

Constraints and indexes:

    SELECT con.conname, con.contype, pg_catalog.pg_get_constraintdef(con.oid) AS definition
    FROM pg_catalog.pg_constraint AS con
    JOIN pg_catalog.pg_class AS t ON t.oid = con.conrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = t.relnamespace
    WHERE n.nspname = 'gym_management_private'
      AND t.relname = 'gym_member_sessions'
    ORDER BY con.conname;

    SELECT i.indexname, i.indexdef
    FROM pg_catalog.pg_indexes AS i
    WHERE i.schemaname = 'gym_management_private'
      AND i.tablename = 'gym_member_sessions'
    ORDER BY i.indexname;

Direct table grants (the session table is RPC-only, including for service_role):

    SELECT r.rolname,
           has_table_privilege(r.oid, 'gym_management_private.gym_member_sessions', 'SELECT') AS can_select,
           has_table_privilege(r.oid, 'gym_management_private.gym_member_sessions', 'INSERT') AS can_insert,
           has_table_privilege(r.oid, 'gym_management_private.gym_member_sessions', 'UPDATE') AS can_update,
           has_table_privilege(r.oid, 'gym_management_private.gym_member_sessions', 'DELETE') AS can_delete
    FROM pg_catalog.pg_roles AS r
    WHERE r.rolname IN ('anon', 'authenticated', 'service_role')
    ORDER BY r.rolname;

    SELECT COALESCE(r.rolname, 'PUBLIC') AS grantee, a.privilege_type, a.is_grantable
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) AS a
    LEFT JOIN pg_catalog.pg_roles AS r ON r.oid = a.grantee
    WHERE n.nspname = 'gym_management_private'
      AND c.relname = 'gym_member_sessions'
      AND (a.grantee = 0 OR r.rolname IN ('anon', 'authenticated', 'service_role'))
    ORDER BY grantee, a.privilege_type;

Expected: all has_table_privilege flags are false; the second query returns no rows for PUBLIC, anon, authenticated, or service_role. The SECURITY DEFINER RPC grants provide the intended server-only access.
Session RPCs: signatures, SECURITY DEFINER, search_path, and effective ACL entries. PUBLIC is represented by grantee OID 0 in aclexplode.

    WITH target_functions AS (
      SELECT p.oid, p.prosecdef, p.proconfig, p.proowner, p.proacl
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN (
          'create_gym_member_session',
          'resolve_gym_member_session',
          'resolve_active_gym_member_login',
          'rotate_gym_member_session',
          'claim_gym_member_session_refresh',
          'release_gym_member_session_refresh',
          'mark_gym_member_session_refresh_uncertain',
          'mark_gym_member_session_refresh_dispatched',
          'confirm_gym_member_session_refresh',
          'revoke_gym_member_session',
          'revoke_all_gym_member_sessions_for_auth_user',
          'cleanup_expired_gym_member_sessions'
        )
    ),
    function_acl AS (
      SELECT f.oid,
             bool_or(a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_execute,
             bool_or(r.rolname = 'anon' AND a.privilege_type = 'EXECUTE') AS anon_execute,
             bool_or(r.rolname = 'authenticated' AND a.privilege_type = 'EXECUTE') AS authenticated_execute,
             bool_or(r.rolname = 'service_role' AND a.privilege_type = 'EXECUTE') AS service_role_execute
      FROM target_functions AS f
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(f.proacl, pg_catalog.acldefault('f', f.proowner))
      ) AS a
      LEFT JOIN pg_catalog.pg_roles AS r ON r.oid = a.grantee
      GROUP BY f.oid
    )
    SELECT f.oid::regprocedure AS function_signature,
           f.prosecdef AS security_definer,
           f.proconfig AS function_settings,
           a.public_execute,
           a.anon_execute,
           a.authenticated_execute,
           a.service_role_execute
    FROM target_functions AS f
    JOIN function_acl AS a USING (oid)
    ORDER BY f.oid::regprocedure::text;

Policies on the private session table:

    SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'gym_management_private'
      AND tablename = 'gym_member_sessions'
    ORDER BY policyname;

Expected: table RLS is enabled; direct PUBLIC, anon, authenticated, and service_role table access is denied; session RPCs are SECURITY DEFINER with empty search_path and intended service-only execution grants. Verify every function row against the exact signatures and grants in the six source migrations; a missing function or unexpected ACL is not a pass. The ACL query reports explicit/default ACL entries; role membership can also confer privileges, so assess effective access if role memberships have changed.

## Execution precautions

- Confirm the target Supabase project and take/verify a database backup before any production change.
- Confirm prerequisite migrations 202611230001 and 202611260001 are applied and all preflight results match expectations.
- Review migration history and existing objects; do not infer application state from a missing migration-history table alone.
- Apply either APPLY_ALL_TRANSACTION.sql once, or the six originals in order—never both.
- If execution fails, stop. The transaction-wrapped bundle should roll back atomically, but do not retry until database state has been inspected.
- After success, run the post-deployment queries and test through the approved application release.
- This package does not include or execute production credentials, environment settings, or application deployment.

## Checksums

SHA256SUMS.txt contains SHA-256 digests for the six copied original SQL files.