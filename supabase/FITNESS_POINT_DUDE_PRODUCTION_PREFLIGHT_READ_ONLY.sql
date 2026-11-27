-- FITNESS POINT DUDE: READ-ONLY PRODUCTION PREFLIGHT
-- Catalog-only checks. This script contains SELECT/CTE statements and does not change database state.
-- Run the complete script in the intended Supabase SQL Editor project.
-- All findings are returned in one final result set: check_name, status, details.
-- PASS = check passed; WARNING = manually inspect; STOP = do not run the feature package until resolved.
-- Migration-history availability is checked but never assumed.
-- Replay migration 202611280001 was applied separately after feature migrations 202611270001-202611270005; verify it and do not rerun it.

WITH
check_01 AS (
-- FITNESS POINT DUDE: READ-ONLY PRODUCTION PREFLIGHT
-- PostgreSQL/Supabase catalog inspection only. All executable statements are SELECT queries.
-- No migration history is assumed. No database state is changed.
-- Run the complete script in the intended Supabase SQL Editor project.
-- PASS = prerequisite is present or a migration target is absent.
-- WARNING = inspect the note; WARNING is not permission to proceed.
-- STOP = do not run the feature migration package until the result is resolved.

-- 1. Execution role and schema context.
SELECT
  current_user AS effective_user,
  session_user AS session_role,
  current_schema() AS current_schema_name,
  current_schemas(true) AS effective_search_path,
  CASE WHEN current_user = 'postgres' THEN 'PASS'
       ELSE 'STOP: planned migration requires postgres role' END AS role_result,
  CASE WHEN current_schema() = 'public' THEN 'PASS'
       ELSE 'WARNING: verify intended project/schema context' END AS schema_context_result
),
check_02 AS (
WITH required_schemas(schema_name, needs_create) AS (
  VALUES ('public'::text, true), ('auth'::text, false),
         ('gym_management_private'::text, true)
)
SELECT
  r.schema_name,
  (n.oid IS NOT NULL) AS schema_exists,
  CASE WHEN n.oid IS NULL THEN false
       ELSE pg_catalog.has_schema_privilege(current_user, n.oid, 'USAGE') END AS can_use,
  CASE WHEN NOT r.needs_create THEN NULL
       WHEN n.oid IS NULL THEN false
       ELSE pg_catalog.has_schema_privilege(current_user, n.oid, 'CREATE') END AS can_create,
  CASE WHEN n.oid IS NULL THEN 'STOP: required schema missing'
       WHEN NOT pg_catalog.has_schema_privilege(current_user, n.oid, 'USAGE') THEN 'STOP: USAGE missing'
       WHEN r.needs_create AND NOT pg_catalog.has_schema_privilege(current_user, n.oid, 'CREATE')
         THEN 'STOP: CREATE missing'
       ELSE 'PASS' END AS result
FROM required_schemas r
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = r.schema_name
ORDER BY r.schema_name
),
check_03 AS (
SELECT r.role_name, (p.oid IS NOT NULL) AS role_exists,
       CASE WHEN p.oid IS NULL THEN 'STOP: expected Supabase role missing' ELSE 'PASS' END AS result
FROM (VALUES ('anon'::text), ('authenticated'::text), ('service_role'::text)) r(role_name)
LEFT JOIN pg_catalog.pg_roles p ON p.rolname = r.role_name
ORDER BY r.role_name
),
check_04 AS (
-- 2. Launch prerequisites: scaling objects and base gym/auth objects.
-- The scaling migration is not included in the pending feature package.
WITH required_objects(object_type, object_name, object_oid) AS (
  VALUES
    ('schema'::text, 'gym_management_private'::text,
      pg_catalog.to_regnamespace('gym_management_private')::oid),
    ('table', 'gym_management_private.gym_api_rate_limits',
      pg_catalog.to_regclass('gym_management_private.gym_api_rate_limits')::oid),
    ('table', 'public.gym_admins', pg_catalog.to_regclass('public.gym_admins')::oid),
    ('table', 'public.gym_members', pg_catalog.to_regclass('public.gym_members')::oid),
    ('table', 'public.gym_attendance', pg_catalog.to_regclass('public.gym_attendance')::oid),
    ('table', 'public.gym_fees', pg_catalog.to_regclass('public.gym_fees')::oid),
    ('table', 'public.gym_payments', pg_catalog.to_regclass('public.gym_payments')::oid),
    ('table', 'auth.users', pg_catalog.to_regclass('auth.users')::oid),
    ('index', 'gym_management_private.gym_api_rate_limits_window_idx',
      pg_catalog.to_regclass('gym_management_private.gym_api_rate_limits_window_idx')::oid),
    ('index', 'public.gym_members_active_name_cursor_idx',
      pg_catalog.to_regclass('public.gym_members_active_name_cursor_idx')::oid),
    ('index', 'public.gym_fees_due_cursor_idx',
      pg_catalog.to_regclass('public.gym_fees_due_cursor_idx')::oid),
    ('index', 'public.gym_payments_cursor_idx',
      pg_catalog.to_regclass('public.gym_payments_cursor_idx')::oid),
    ('index', 'public.gym_payments_paid_at_cursor_idx',
      pg_catalog.to_regclass('public.gym_payments_paid_at_cursor_idx')::oid),
    ('function', 'public.is_gym_admin()',
      pg_catalog.to_regprocedure('public.is_gym_admin()')::oid),
    ('function', 'public.record_gym_payment(uuid,numeric,text,text,date)',
      pg_catalog.to_regprocedure('public.record_gym_payment(uuid,numeric,text,text,date)')::oid),
    ('function', 'public.consume_gym_api_limit(text)',
      pg_catalog.to_regprocedure('public.consume_gym_api_limit(text)')::oid),
    ('function', 'public.gym_admin_dashboard_stats()',
      pg_catalog.to_regprocedure('public.gym_admin_dashboard_stats()')::oid),
    ('function', 'public.gym_admin_fee_page(text,text,integer,timestamptz,uuid,date,date)',
      pg_catalog.to_regprocedure('public.gym_admin_fee_page(text,text,integer,timestamptz,uuid,date,date)')::oid),
    ('function', 'public.gym_admin_payment_page(text,date,date,integer,timestamptz,uuid)',
      pg_catalog.to_regprocedure('public.gym_admin_payment_page(text,date,date,integer,timestamptz,uuid)')::oid),
    ('function', 'public.gym_admin_attendance_summary(date,date)',
      pg_catalog.to_regprocedure('public.gym_admin_attendance_summary(date,date)')::oid),
    ('function', 'auth.uid()', pg_catalog.to_regprocedure('auth.uid()')::oid),
    ('function', 'pg_catalog.gen_random_uuid()',
      pg_catalog.to_regprocedure('pg_catalog.gen_random_uuid()')::oid)
)
SELECT object_type, object_name, (object_oid IS NOT NULL) AS object_exists,
       CASE WHEN object_oid IS NULL THEN 'STOP: launch prerequisite missing' ELSE 'PASS' END AS result
FROM required_objects
ORDER BY object_type, object_name
),
check_05 AS (
-- Verify key scaling function security and role grants.
SELECT
  p.oid::pg_catalog.regprocedure AS function_signature,
  p.prosecdef AS security_definer,
  p.proconfig AS function_settings,
  CASE WHEN a.oid IS NULL THEN NULL
       ELSE pg_catalog.has_function_privilege(a.rolname, p.oid, 'EXECUTE') END AS authenticated_can_execute,
  CASE WHEN n.oid IS NULL THEN NULL
       ELSE pg_catalog.has_function_privilege(n.rolname, p.oid, 'EXECUTE') END AS anon_can_execute,
  CASE WHEN p.oid IS NULL THEN 'STOP: function missing'
       WHEN NOT p.prosecdef THEN 'WARNING: inspect expected SECURITY DEFINER behavior'
       WHEN a.oid IS NULL OR NOT pg_catalog.has_function_privilege(a.rolname, p.oid, 'EXECUTE')
         THEN 'STOP: authenticated EXECUTE missing'
       WHEN n.oid IS NOT NULL AND pg_catalog.has_function_privilege(n.rolname, p.oid, 'EXECUTE')
         THEN 'STOP: anon can execute admin limiter'
       ELSE 'PASS' END AS result
FROM (SELECT pg_catalog.to_regprocedure('public.consume_gym_api_limit(text)')::oid AS oid) x
LEFT JOIN pg_catalog.pg_proc p ON p.oid = x.oid
LEFT JOIN pg_catalog.pg_roles a ON a.rolname = 'authenticated'
LEFT JOIN pg_catalog.pg_roles n ON n.rolname = 'anon'
),
check_06 AS (
-- 3. Feature migration fingerprints. Any nonzero count means STOP and review;
-- a complete count suggests already applied, a partial count suggests partial application.
WITH fingerprints(migration_id, seen, expected) AS (
  SELECT '202611270001'::text,
    (CASE WHEN pg_catalog.to_regclass('public.gym_feedback') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_moderation_queue_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_public_order_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_public') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_admin') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regprocedure('public.gym_feedback_touch_updated_at()') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_trigger tr JOIN pg_catalog.pg_class c ON c.oid=tr.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND tr.tgname='gym_feedback_touch_updated_at' AND NOT tr.tgisinternal) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_feedback' AND p.policyname='gym_feedback_public_read_approved') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_feedback' AND p.policyname='gym_feedback_admin_all') THEN 1 ELSE 0 END), 9
  UNION ALL
  SELECT '202611270002',
    (CASE WHEN pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits_window_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regprocedure('public.consume_gym_feedback_submission_limit(text)') IS NOT NULL THEN 1 ELSE 0 END), 3
  UNION ALL
  SELECT '202611270003',
    (CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND a.attname='is_published' AND a.attnum>0 AND NOT a.attisdropped) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND a.attname='published_at' AND a.attnum>0 AND NOT a.attisdropped) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND a.attname='published_by' AND a.attnum>0 AND NOT a.attisdropped) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_constraint co JOIN pg_catalog.pg_class c ON c.oid=co.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND co.conname='gym_feedback_publish_visibility_check') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback_public' AND c.relkind='v' AND pg_catalog.pg_get_viewdef(c.oid,true) ILIKE '%is_published%') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='gym_feedback_admin' AND column_name='is_published') THEN 1 ELSE 0 END), 6
  UNION ALL
  SELECT '202611270004',
    (CASE WHEN pg_catalog.to_regclass('public.gym_events_offers') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_public_active_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_admin_filter_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_public') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_admin') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regprocedure('public.gym_events_offers_touch_updated_at()') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_trigger tr JOIN pg_catalog.pg_class c ON c.oid=tr.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_events_offers' AND tr.tgname='gym_events_offers_touch_updated_at' AND NOT tr.tgisinternal) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_events_offers' AND p.policyname='gym_events_offers_public_read_active') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_events_offers' AND p.policyname='gym_events_offers_admin_all') THEN 1 ELSE 0 END), 9
  UNION ALL
  SELECT '202611270005',
    (CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_feedback' AND p.policyname='gym_feedback_public_read_approved' AND p.qual ILIKE '%is_published%') THEN 1 ELSE 0 END), 1
)
SELECT migration_id, seen AS fingerprint_objects_found, expected AS expected_fingerprint_count,
       CASE WHEN seen = 0 THEN 'PASS: no known object footprint'
            WHEN seen = expected THEN 'STOP: complete footprint; likely already applied'
            ELSE 'STOP: partial footprint; do not run package' END AS result
FROM fingerprints
ORDER BY migration_id
),
check_07 AS (
-- 4. Target tables, all migration-created columns, and view collisions.
WITH targets(migration_id, schema_name, table_name) AS (
  VALUES
    ('202611270001'::text, 'public'::text, 'gym_feedback'::text),
    ('202611270002', 'gym_management_private', 'gym_feedback_rate_limits'),
    ('202611270004', 'public', 'gym_events_offers')
)
SELECT migration_id, schema_name || '.' || table_name AS target, c.relkind,
       CASE WHEN c.oid IS NULL THEN 'PASS: absent'
            ELSE 'STOP: relation exists; inspect partial application' END AS result
FROM targets t
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=t.schema_name
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=t.table_name
ORDER BY migration_id
),
check_08 AS (
WITH targets(migration_id, schema_name, table_name, column_name, expected_type) AS (
  VALUES
    ('202611270001'::text, 'public'::text, 'gym_feedback'::text, 'id'::text, 'uuid'::text),
    ('202611270001', 'public', 'gym_feedback', 'name', 'text'),
    ('202611270001', 'public', 'gym_feedback', 'message', 'text'),
    ('202611270001', 'public', 'gym_feedback', 'rating', 'smallint'),
    ('202611270001', 'public', 'gym_feedback', 'public_consent', 'boolean'),
    ('202611270001', 'public', 'gym_feedback', 'status', 'text'),
    ('202611270001', 'public', 'gym_feedback', 'is_pinned', 'boolean'),
    ('202611270001', 'public', 'gym_feedback', 'created_at', 'timestamp with time zone'),
    ('202611270001', 'public', 'gym_feedback', 'updated_at', 'timestamp with time zone'),
    ('202611270001', 'public', 'gym_feedback', 'moderated_by', 'uuid'),
    ('202611270001', 'public', 'gym_feedback', 'moderated_at', 'timestamp with time zone'),
    ('202611270001', 'public', 'gym_feedback', 'moderation_note', 'text'),
    ('202611270001', 'public', 'gym_feedback', 'updated_by', 'uuid'),
    ('202611270002', 'gym_management_private', 'gym_feedback_rate_limits', 'fingerprint', 'text'),
    ('202611270002', 'gym_management_private', 'gym_feedback_rate_limits', 'window_start', 'timestamp with time zone'),
    ('202611270002', 'gym_management_private', 'gym_feedback_rate_limits', 'request_count', 'integer'),
    ('202611270003', 'public', 'gym_feedback', 'is_published', 'boolean'),
    ('202611270003', 'public', 'gym_feedback', 'published_at', 'timestamp with time zone'),
    ('202611270003', 'public', 'gym_feedback', 'published_by', 'uuid'),
    ('202611270004', 'public', 'gym_events_offers', 'id', 'uuid'),
    ('202611270004', 'public', 'gym_events_offers', 'title', 'text'),
    ('202611270004', 'public', 'gym_events_offers', 'description', 'text'),
    ('202611270004', 'public', 'gym_events_offers', 'image_url', 'text'),
    ('202611270004', 'public', 'gym_events_offers', 'event_type', 'text'),
    ('202611270004', 'public', 'gym_events_offers', 'start_date', 'date'),
    ('202611270004', 'public', 'gym_events_offers', 'end_date', 'date'),
    ('202611270004', 'public', 'gym_events_offers', 'status', 'text'),
    ('202611270004', 'public', 'gym_events_offers', 'is_pinned', 'boolean'),
    ('202611270004', 'public', 'gym_events_offers', 'created_at', 'timestamp with time zone'),
    ('202611270004', 'public', 'gym_events_offers', 'updated_at', 'timestamp with time zone'),
    ('202611270004', 'public', 'gym_events_offers', 'created_by', 'uuid'),
    ('202611270004', 'public', 'gym_events_offers', 'updated_by', 'uuid'),
    ('202611270004', 'public', 'gym_events_offers', 'published_at', 'timestamp with time zone'),
    ('202611270004', 'public', 'gym_events_offers', 'published_by', 'uuid'),
    ('202611270004', 'public', 'gym_events_offers', 'archived_at', 'timestamp with time zone'),
    ('202611270004', 'public', 'gym_events_offers', 'archived_by', 'uuid')
)
SELECT
  migration_id,
  schema_name || '.' || table_name || '.' || column_name AS target,
  expected_type,
  pg_catalog.format_type(a.atttypid, a.atttypmod) AS existing_type,
  CASE WHEN c.oid IS NULL THEN 'PASS: parent table absent'
       WHEN a.attnum IS NULL THEN 'PASS: column absent'
       WHEN a.atttypid = pg_catalog.to_regtype(expected_type) THEN 'STOP: column already exists'
       ELSE 'STOP: column exists with different type' END AS result
FROM targets t
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=t.schema_name
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=t.table_name
LEFT JOIN pg_catalog.pg_attribute a
  ON a.attrelid=c.oid AND a.attname=t.column_name AND a.attnum>0 AND NOT a.attisdropped
ORDER BY migration_id, target
),
check_09 AS (
WITH targets(migration_id, schema_name, view_name) AS (
  VALUES
    ('202611270001'::text, 'public'::text, 'gym_feedback_public'::text),
    ('202611270001', 'public', 'gym_feedback_admin'),
    ('202611270004', 'public', 'gym_events_offers_public'),
    ('202611270004', 'public', 'gym_events_offers_admin')
)
SELECT migration_id, schema_name || '.' || view_name AS target, c.relkind,
       CASE WHEN c.oid IS NULL THEN 'PASS: absent'
            WHEN c.relkind='v' THEN 'STOP: view exists; inspect definition'
            ELSE 'STOP: same-name relation exists with different kind' END AS result,
       CASE WHEN c.relkind='v' THEN pg_catalog.pg_get_viewdef(c.oid,true) END AS existing_definition
FROM targets t
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=t.schema_name
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=t.view_name
ORDER BY migration_id
),
check_10 AS (
-- 5. Target functions, indexes, triggers, policies, and constraints.
WITH targets(migration_id, object_type, schema_name, object_name, parent_name, identity_args) AS (
  VALUES
    ('202611270001'::text, 'function'::text, 'public'::text, 'gym_feedback_touch_updated_at'::text, ''::text, ''::text),
    ('202611270002', 'function', 'public', 'consume_gym_feedback_submission_limit', '', 'text'),
    ('202611270004', 'function', 'public', 'gym_events_offers_touch_updated_at', '', ''),
    ('202611270001', 'index', 'public', 'gym_feedback_moderation_queue_idx', '', ''),
    ('202611270001', 'index', 'public', 'gym_feedback_public_order_idx', '', ''),
    ('202611270002', 'index', 'gym_management_private', 'gym_feedback_rate_limits_window_idx', '', ''),
    ('202611270004', 'index', 'public', 'gym_events_offers_public_active_idx', '', ''),
    ('202611270004', 'index', 'public', 'gym_events_offers_admin_filter_idx', '', ''),
    ('202611270001', 'policy', 'public', 'gym_feedback_public_read_approved', 'gym_feedback', ''),
    ('202611270001', 'policy', 'public', 'gym_feedback_admin_all', 'gym_feedback', ''),
    ('202611270004', 'policy', 'public', 'gym_events_offers_public_read_active', 'gym_events_offers', ''),
    ('202611270004', 'policy', 'public', 'gym_events_offers_admin_all', 'gym_events_offers', ''),
    ('202611270001', 'trigger', 'public', 'gym_feedback_touch_updated_at', 'gym_feedback', ''),
    ('202611270004', 'trigger', 'public', 'gym_events_offers_touch_updated_at', 'gym_events_offers', ''),
    ('202611270001', 'constraint', 'public', 'gym_feedback_moderation_timestamp_check', 'gym_feedback', ''),
    ('202611270001', 'constraint', 'public', 'gym_feedback_pin_visibility_check', 'gym_feedback', ''),
    ('202611270003', 'constraint', 'public', 'gym_feedback_publish_visibility_check', 'gym_feedback', ''),
    ('202611270004', 'constraint', 'public', 'gym_events_offers_dates_check', 'gym_events_offers', ''),
    ('202611270004', 'constraint', 'public', 'gym_events_offers_publication_state_check', 'gym_events_offers', ''),
    ('202611270004', 'constraint', 'public', 'gym_events_offers_archive_state_check', 'gym_events_offers', ''),
    ('202611270004', 'constraint', 'public', 'gym_events_offers_pin_state_check', 'gym_events_offers', '')
),
found AS (
  SELECT t.*,
    CASE WHEN object_type='function' THEN pg_catalog.to_regprocedure(
      schema_name || '.' || object_name || '(' || identity_args || ')')::oid
    WHEN object_type='index' THEN pg_catalog.to_regclass(schema_name || '.' || object_name)::oid
    ELSE NULL::oid END AS object_oid,
    CASE WHEN object_type='policy' THEN EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies p
      WHERE p.schemaname=schema_name AND p.tablename=parent_name AND p.policyname=object_name)
    WHEN object_type='trigger' THEN EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger tr JOIN pg_catalog.pg_class c ON c.oid=tr.tgrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=schema_name AND c.relname=parent_name AND tr.tgname=object_name AND NOT tr.tgisinternal)
    WHEN object_type='constraint' THEN EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint co JOIN pg_catalog.pg_class c ON c.oid=co.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=schema_name AND c.relname=parent_name AND co.conname=object_name)
    ELSE false END AS exists_by_catalog
  FROM targets t
)
SELECT migration_id, object_type,
  CASE WHEN object_type IN ('policy','trigger','constraint')
       THEN schema_name || '.' || parent_name || '.' || object_name
       ELSE schema_name || '.' || object_name ||
         CASE WHEN object_type='function' THEN '(' || identity_args || ')' ELSE '' END END AS target,
  CASE WHEN object_oid IS NOT NULL OR exists_by_catalog THEN 'STOP: object exists'
       ELSE 'PASS: absent' END AS result,
  CASE WHEN object_type='index' AND object_oid IS NOT NULL
       THEN pg_catalog.pg_get_indexdef(object_oid) END AS existing_index_definition
FROM found
ORDER BY migration_id, object_type, target
),
check_11 AS (
-- 6. Migration history table presence. If present, inspect its rows separately;
-- absence is a WARNING and is not evidence that migrations were not applied.
SELECT
  pg_catalog.to_regclass('supabase_migrations.schema_migrations') AS history_relation,
  CASE WHEN pg_catalog.to_regclass('supabase_migrations.schema_migrations') IS NULL
       THEN 'WARNING: history relation absent; rely on catalog inventory, not assumed history'
       ELSE 'WARNING: history relation exists; compare its rows with catalog inventory'
  END AS result
),
check_12 AS (
-- 7. Per-migration status summary from object fingerprints.
-- Any nonzero footprint is STOP: do not rerun the combined feature package.
WITH migration_status(migration_id, expected_count, seen_count) AS (
  SELECT '202611270001'::text, 9,
    (CASE WHEN pg_catalog.to_regclass('public.gym_feedback') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_moderation_queue_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_public_order_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_public') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_feedback_admin') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regprocedure('public.gym_feedback_touch_updated_at()') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_trigger tr JOIN pg_catalog.pg_class c ON c.oid=tr.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND tr.tgname='gym_feedback_touch_updated_at' AND NOT tr.tgisinternal) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_feedback' AND p.policyname='gym_feedback_public_read_approved') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_feedback' AND p.policyname='gym_feedback_admin_all') THEN 1 ELSE 0 END)
  UNION ALL
  SELECT '202611270002', 3,
    (CASE WHEN pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits_window_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regprocedure('public.consume_gym_feedback_submission_limit(text)') IS NOT NULL THEN 1 ELSE 0 END)
  UNION ALL
  SELECT '202611270003', 6,
    (CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND a.attname='is_published' AND a.attnum>0 AND NOT a.attisdropped) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND a.attname='published_at' AND a.attnum>0 AND NOT a.attisdropped) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid=a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND a.attname='published_by' AND a.attnum>0 AND NOT a.attisdropped) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_constraint co JOIN pg_catalog.pg_class c ON c.oid=co.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback' AND co.conname='gym_feedback_publish_visibility_check') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_feedback_public' AND c.relkind='v' AND pg_catalog.pg_get_viewdef(c.oid,true) ILIKE '%is_published%') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='gym_feedback_admin' AND column_name='is_published') THEN 1 ELSE 0 END)
  UNION ALL
  SELECT '202611270004', 9,
    (CASE WHEN pg_catalog.to_regclass('public.gym_events_offers') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_public_active_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_admin_filter_idx') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_public') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regclass('public.gym_events_offers_admin') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN pg_catalog.to_regprocedure('public.gym_events_offers_touch_updated_at()') IS NOT NULL THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_trigger tr JOIN pg_catalog.pg_class c ON c.oid=tr.tgrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='gym_events_offers' AND tr.tgname='gym_events_offers_touch_updated_at' AND NOT tr.tgisinternal) THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_events_offers' AND p.policyname='gym_events_offers_public_read_active') THEN 1 ELSE 0 END
     + CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname='public' AND p.tablename='gym_events_offers' AND p.policyname='gym_events_offers_admin_all') THEN 1 ELSE 0 END)
  UNION ALL
  SELECT '202611270005', 1,
    CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_policies p
      WHERE p.schemaname='public' AND p.tablename='gym_feedback'
        AND p.policyname='gym_feedback_public_read_approved'
        AND p.qual ILIKE '%is_published%') THEN 1 ELSE 0 END
)
SELECT migration_id, seen_count, expected_count,
  CASE WHEN seen_count=0 THEN 'PASS: no known migration footprint'
       WHEN seen_count=expected_count THEN 'STOP: full known footprint; likely applied'
       ELSE 'STOP: partial migration footprint' END AS result
FROM migration_status
ORDER BY migration_id
),
check_13 AS (
-- 8. Existing target definitions and policy expressions, if any.
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
  pg_catalog.pg_get_function_result(p.oid) AS return_type,
  p.prosecdef AS security_definer,
  p.proconfig AS function_settings,
  pg_catalog.pg_get_functiondef(p.oid) AS existing_definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.proname IN ('gym_feedback_touch_updated_at',
    'consume_gym_feedback_submission_limit', 'gym_events_offers_touch_updated_at')
ORDER BY p.proname, identity_arguments
),
check_14 AS (
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname='public'
  AND ((tablename='gym_feedback' AND policyname IN
      ('gym_feedback_public_read_approved','gym_feedback_admin_all'))
    OR (tablename='gym_events_offers' AND policyname IN
      ('gym_events_offers_public_read_active','gym_events_offers_admin_all')))
ORDER BY tablename, policyname
),
check_15 AS (
SELECT n.nspname AS schema_name, c.relname AS table_name, tr.tgname AS trigger_name,
       pg_catalog.pg_get_triggerdef(tr.oid, true) AS existing_definition
FROM pg_catalog.pg_trigger tr
JOIN pg_catalog.pg_class c ON c.oid=tr.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE NOT tr.tgisinternal AND n.nspname='public'
  AND ((c.relname='gym_feedback' AND tr.tgname='gym_feedback_touch_updated_at')
    OR (c.relname='gym_events_offers' AND tr.tgname='gym_events_offers_touch_updated_at'))
ORDER BY c.relname, tr.tgname
),
check_16 AS (
SELECT n.nspname AS schema_name, c.relname AS table_name, co.conname AS constraint_name,
       pg_catalog.pg_get_constraintdef(co.oid, true) AS existing_definition
FROM pg_catalog.pg_constraint co
JOIN pg_catalog.pg_class c ON c.oid=co.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
  AND ((c.relname='gym_feedback' AND co.conname IN
      ('gym_feedback_moderation_timestamp_check','gym_feedback_pin_visibility_check',
       'gym_feedback_publish_visibility_check'))
    OR (c.relname='gym_events_offers' AND co.conname IN
      ('gym_events_offers_dates_check','gym_events_offers_publication_state_check',
       'gym_events_offers_archive_state_check','gym_events_offers_pin_state_check')))
ORDER BY c.relname, co.conname
),
check_17 AS (
-- Scaling prerequisite index definitions and private-table RLS state.
SELECT n.nspname AS schema_name, c.relname AS index_name,
       pg_catalog.pg_get_indexdef(c.oid) AS index_definition
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind='i'
  AND ((n.nspname='gym_management_private' AND c.relname='gym_api_rate_limits_window_idx')
    OR (n.nspname='public' AND c.relname IN
      ('gym_members_active_name_cursor_idx','gym_fees_due_cursor_idx',
       'gym_payments_cursor_idx','gym_payments_paid_at_cursor_idx')))
ORDER BY n.nspname, c.relname
),
check_18 AS (
SELECT n.nspname AS schema_name, c.relname AS table_name,
       c.relrowsecurity AS row_level_security_enabled,
       c.relforcerowsecurity AS row_level_security_forced,
       pg_catalog.pg_get_userbyid(c.relowner) AS table_owner
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='gym_management_private' AND c.relname='gym_api_rate_limits'
)
,
final_results AS (
  SELECT 'Execution role'::text AS check_name, CASE WHEN role_result='PASS' THEN 'PASS' ELSE 'STOP' END::text AS status, jsonb_build_object('effective_user',effective_user,'session_role',session_role,'role_result',role_result)::jsonb AS details FROM check_01
  UNION ALL
  SELECT 'Current schema context', CASE WHEN schema_context_result='PASS' THEN 'PASS' ELSE 'WARNING' END, jsonb_build_object('current_schema',current_schema_name,'search_path',effective_search_path,'result',schema_context_result) FROM check_01
  UNION ALL
  SELECT 'Required schema privileges: '||schema_name, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('schema_exists',schema_exists,'can_use',can_use,'can_create',can_create,'result',result) FROM check_02
  UNION ALL
  SELECT 'Supabase role: '||role_name, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('role_exists',role_exists,'result',result) FROM check_03
  UNION ALL
  SELECT 'Launch prerequisite: '||object_name, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('object_type',object_type,'exists',object_exists,'result',result) FROM check_04
  UNION ALL
  SELECT 'Scaling API limiter security', CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('function_signature',function_signature,'security_definer',security_definer,'function_settings',function_settings,'authenticated_can_execute',authenticated_can_execute,'anon_can_execute',anon_can_execute,'result',result) FROM check_05
  UNION ALL
  SELECT 'Feature migration fingerprint: '||migration_id, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('objects_found',fingerprint_objects_found,'expected_fingerprint_count',expected_fingerprint_count,'result',result) FROM check_06
  UNION ALL
  SELECT 'Feature table collision: '||target, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('relkind',relkind,'result',result) FROM check_07
  UNION ALL
  SELECT 'Feature column collision: '||target, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('expected_type',expected_type,'existing_type',existing_type,'result',result) FROM check_08
  UNION ALL
  SELECT 'Feature view collision: '||target, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('relkind',relkind,'result',result,'existing_definition',existing_definition) FROM check_09
  UNION ALL
  SELECT 'Feature object collision: '||target, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('migration_id',migration_id,'object_type',object_type,'result',result,'existing_index_definition',existing_index_definition) FROM check_10
  UNION ALL
  SELECT 'Migration history availability', CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('history_relation',history_relation,'result',result) FROM check_11
  UNION ALL
  SELECT 'Feature migration status: '||migration_id, CASE WHEN (result) LIKE 'PASS%' THEN 'PASS' WHEN (result) LIKE 'WARNING%' THEN 'WARNING' ELSE 'STOP' END, jsonb_build_object('fingerprint_objects_found',seen_count,'expected_fingerprint_count',expected_count,'result',result) FROM check_12
  UNION ALL
  SELECT 'Existing target function definition: '||function_name||'('||identity_arguments||')', 'STOP'::text, jsonb_build_object('schema',schema_name,'function',function_name,'identity_arguments',identity_arguments,'return_type',return_type,'security_definer',security_definer,'settings',function_settings,'definition',existing_definition) FROM check_13
  UNION ALL
  SELECT 'Existing target function definition', 'PASS'::text, jsonb_build_object('result','No matching pre-existing target objects found')::jsonb WHERE NOT EXISTS (SELECT 1 FROM check_13)
  UNION ALL
  SELECT 'Existing target policy: '||tablename||'.'||policyname, 'STOP'::text, jsonb_build_object('schema',schemaname,'table',tablename,'policy',policyname,'permissive',permissive,'roles',roles,'command',cmd,'using',qual,'with_check',with_check) FROM check_14
  UNION ALL
  SELECT 'Existing target policy', 'PASS'::text, jsonb_build_object('result','No matching pre-existing target objects found')::jsonb WHERE NOT EXISTS (SELECT 1 FROM check_14)
  UNION ALL
  SELECT 'Existing target trigger: '||table_name||'.'||trigger_name, 'STOP'::text, jsonb_build_object('schema',schema_name,'table',table_name,'trigger',trigger_name,'definition',existing_definition) FROM check_15
  UNION ALL
  SELECT 'Existing target trigger', 'PASS'::text, jsonb_build_object('result','No matching pre-existing target objects found')::jsonb WHERE NOT EXISTS (SELECT 1 FROM check_15)
  UNION ALL
  SELECT 'Existing target constraint: '||table_name||'.'||constraint_name, 'STOP'::text, jsonb_build_object('schema',schema_name,'table',table_name,'constraint',constraint_name,'definition',existing_definition) FROM check_16
  UNION ALL
  SELECT 'Existing target constraint', 'PASS'::text, jsonb_build_object('result','No matching pre-existing target objects found')::jsonb WHERE NOT EXISTS (SELECT 1 FROM check_16)
  UNION ALL
  SELECT 'Scaling prerequisite index definition: '||index_name, 'WARNING'::text, jsonb_build_object('schema',schema_name,'definition',index_definition,'review','Compare with the scaling migration definition') FROM check_17
  UNION ALL
  SELECT 'Private rate-limit table RLS', CASE WHEN row_level_security_enabled THEN 'PASS' ELSE 'STOP' END::text, jsonb_build_object('schema',schema_name,'table',table_name,'rls_enabled',row_level_security_enabled,'rls_forced',row_level_security_forced,'owner',table_owner) FROM check_18
  UNION ALL
  SELECT 'Private rate-limit table RLS', 'STOP'::text, jsonb_build_object('result','Scaling prerequisite table is missing') WHERE NOT EXISTS (SELECT 1 FROM check_18)
  UNION ALL
  SELECT 'Replay-protection table exists', CASE WHEN pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays') IS NOT NULL THEN 'PASS' ELSE 'STOP' END::text,
    jsonb_build_object('relation',pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays'),'migration','202611280001_gym_feedback_turnstile_replay.sql')::jsonb
  UNION ALL
  SELECT 'Replay-protection table RLS', CASE WHEN coalesce(c.relrowsecurity,false) THEN 'PASS' ELSE 'STOP' END::text,
    jsonb_build_object('relation',c.oid::regclass,'rls_enabled',coalesce(c.relrowsecurity,false),'owner',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.pg_get_userbyid(c.relowner) END)::jsonb
  FROM (SELECT pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays') AS oid) t
  LEFT JOIN pg_catalog.pg_class c ON c.oid=t.oid
  UNION ALL
  SELECT 'Replay token_digest primary key', CASE WHEN c.oid IS NOT NULL AND EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_attribute a ON a.attrelid=con.conrelid AND a.attname='token_digest' AND a.attnum>0 AND NOT a.attisdropped
      WHERE con.conrelid=c.oid AND con.contype='p' AND con.conkey=ARRAY[a.attnum]::smallint[]
    ) THEN 'PASS' ELSE 'STOP' END::text,
    jsonb_build_object('relation',c.oid::regclass,'primary_keys',coalesce((SELECT jsonb_agg(pg_catalog.pg_get_constraintdef(con.oid)) FROM pg_catalog.pg_constraint con WHERE con.conrelid=c.oid AND con.contype='p'),'[]'::jsonb))::jsonb
  FROM (SELECT pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays') AS oid) t
  LEFT JOIN pg_catalog.pg_class c ON c.oid=t.oid
  UNION ALL
  SELECT 'Replay table direct access blocked', CASE WHEN c.oid IS NOT NULL
      AND NOT pg_catalog.has_table_privilege('anon',c.oid,'SELECT') AND NOT pg_catalog.has_table_privilege('anon',c.oid,'INSERT') AND NOT pg_catalog.has_table_privilege('anon',c.oid,'UPDATE') AND NOT pg_catalog.has_table_privilege('anon',c.oid,'DELETE') AND NOT pg_catalog.has_table_privilege('anon',c.oid,'TRUNCATE') AND NOT pg_catalog.has_table_privilege('anon',c.oid,'REFERENCES') AND NOT pg_catalog.has_table_privilege('anon',c.oid,'TRIGGER')
      AND NOT pg_catalog.has_any_column_privilege('anon',c.oid,'SELECT') AND NOT pg_catalog.has_any_column_privilege('anon',c.oid,'INSERT') AND NOT pg_catalog.has_any_column_privilege('anon',c.oid,'UPDATE')
      AND NOT pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT') AND NOT pg_catalog.has_table_privilege('authenticated',c.oid,'INSERT') AND NOT pg_catalog.has_table_privilege('authenticated',c.oid,'UPDATE') AND NOT pg_catalog.has_table_privilege('authenticated',c.oid,'DELETE') AND NOT pg_catalog.has_table_privilege('authenticated',c.oid,'TRUNCATE') AND NOT pg_catalog.has_table_privilege('authenticated',c.oid,'REFERENCES') AND NOT pg_catalog.has_table_privilege('authenticated',c.oid,'TRIGGER')
      AND NOT pg_catalog.has_any_column_privilege('authenticated',c.oid,'SELECT') AND NOT pg_catalog.has_any_column_privilege('authenticated',c.oid,'INSERT') AND NOT pg_catalog.has_any_column_privilege('authenticated',c.oid,'UPDATE')
      AND NOT pg_catalog.has_table_privilege('service_role',c.oid,'SELECT') AND NOT pg_catalog.has_table_privilege('service_role',c.oid,'INSERT') AND NOT pg_catalog.has_table_privilege('service_role',c.oid,'UPDATE') AND NOT pg_catalog.has_table_privilege('service_role',c.oid,'DELETE') AND NOT pg_catalog.has_table_privilege('service_role',c.oid,'TRUNCATE') AND NOT pg_catalog.has_table_privilege('service_role',c.oid,'REFERENCES') AND NOT pg_catalog.has_table_privilege('service_role',c.oid,'TRIGGER')
      AND NOT pg_catalog.has_any_column_privilege('service_role',c.oid,'SELECT') AND NOT pg_catalog.has_any_column_privilege('service_role',c.oid,'INSERT') AND NOT pg_catalog.has_any_column_privilege('service_role',c.oid,'UPDATE')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl WHERE acl.grantee=0)
      THEN 'PASS' ELSE 'STOP' END::text,
    jsonb_build_object('relation',c.oid::regclass,'anon_select',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.has_table_privilege('anon',c.oid,'SELECT') END,'authenticated_select',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT') END,'service_role_select',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.has_table_privilege('service_role',c.oid,'SELECT') END)::jsonb
  FROM (SELECT pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays') AS oid) t
  LEFT JOIN pg_catalog.pg_class c ON c.oid=t.oid
  UNION ALL
  SELECT 'Replay claim function service_role-only execution', CASE WHEN p.oid IS NOT NULL
      AND coalesce(pg_catalog.has_function_privilege(pg_catalog.to_regrole('service_role'),p.oid,'EXECUTE'),false)
      AND NOT coalesce(pg_catalog.has_function_privilege(pg_catalog.to_regrole('anon'),p.oid,'EXECUTE'),false)
      AND NOT coalesce(pg_catalog.has_function_privilege(pg_catalog.to_regrole('authenticated'),p.oid,'EXECUTE'),false)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')
      THEN 'PASS' ELSE 'STOP' END::text,
    jsonb_build_object('signature',p.oid::regprocedure,'service_role_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege(pg_catalog.to_regrole('service_role'),p.oid,'EXECUTE') END,'anon_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege(pg_catalog.to_regrole('anon'),p.oid,'EXECUTE') END,'authenticated_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege(pg_catalog.to_regrole('authenticated'),p.oid,'EXECUTE') END,'public_execute',CASE WHEN p.oid IS NULL THEN false ELSE EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') END)::jsonb
  FROM (SELECT pg_catalog.to_regprocedure('public.claim_gym_feedback_turnstile_token(text)')::oid AS oid) f
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=f.oid
)
SELECT check_name, status, details
FROM final_results
ORDER BY CASE status WHEN 'STOP' THEN 1 WHEN 'WARNING' THEN 2 ELSE 3 END, check_name;
