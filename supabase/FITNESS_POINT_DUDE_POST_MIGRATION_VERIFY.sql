-- FITNESS POINT DUDE: POST-MIGRATION VERIFICATION
-- Read-only catalog and privilege inspection for feature migrations 202611270001-202611270005 and separate replay migration 202611280001.
-- Replay migration 202611280001 was applied after the five feature migrations; do not reapply it.
-- Run the complete script in Supabase SQL Editor for the intended project.
-- This script does not assume migration-history availability and does not change database state.
-- One final result set is returned: check_name, status (PASS/FAIL/WARN), details.

WITH
expected_columns(schema_name, table_name, column_name, expected_type) AS (
  VALUES
    ('public','gym_feedback','id','uuid'),
    ('public','gym_feedback','name','text'),
    ('public','gym_feedback','message','text'),
    ('public','gym_feedback','rating','smallint'),
    ('public','gym_feedback','public_consent','boolean'),
    ('public','gym_feedback','status','text'),
    ('public','gym_feedback','is_pinned','boolean'),
    ('public','gym_feedback','created_at','timestamp with time zone'),
    ('public','gym_feedback','updated_at','timestamp with time zone'),
    ('public','gym_feedback','moderated_by','uuid'),
    ('public','gym_feedback','moderated_at','timestamp with time zone'),
    ('public','gym_feedback','moderation_note','text'),
    ('public','gym_feedback','updated_by','uuid'),
    ('public','gym_feedback','is_published','boolean'),
    ('public','gym_feedback','published_at','timestamp with time zone'),
    ('public','gym_feedback','published_by','uuid'),
    ('gym_management_private','gym_feedback_rate_limits','fingerprint','text'),
    ('gym_management_private','gym_feedback_rate_limits','window_start','timestamp with time zone'),
    ('gym_management_private','gym_feedback_rate_limits','request_count','integer'),
    ('public','gym_events_offers','id','uuid'),
    ('public','gym_events_offers','title','text'),
    ('public','gym_events_offers','description','text'),
    ('public','gym_events_offers','image_url','text'),
    ('public','gym_events_offers','event_type','text'),
    ('public','gym_events_offers','start_date','date'),
    ('public','gym_events_offers','end_date','date'),
    ('public','gym_events_offers','status','text'),
    ('public','gym_events_offers','is_pinned','boolean'),
    ('public','gym_events_offers','created_at','timestamp with time zone'),
    ('public','gym_events_offers','updated_at','timestamp with time zone'),
    ('public','gym_events_offers','created_by','uuid'),
    ('public','gym_events_offers','updated_by','uuid'),
    ('public','gym_events_offers','published_at','timestamp with time zone'),
    ('public','gym_events_offers','published_by','uuid'),
    ('public','gym_events_offers','archived_at','timestamp with time zone'),
    ('public','gym_events_offers','archived_by','uuid')
),
expected_tables(schema_name, table_name) AS (
  VALUES ('public','gym_feedback'), ('gym_management_private','gym_feedback_rate_limits'),
         ('public','gym_events_offers')
),
expected_views(view_name, expected_columns, expected_invoker, required_predicates) AS (
  VALUES
    ('gym_feedback_public',
      ARRAY['id','name','message','rating','is_pinned','created_at']::text[],
      false, ARRAY['status','approved','public_consent','is_published']::text[]),
    ('gym_feedback_admin',
      ARRAY['id','name','message','rating','public_consent','status','is_pinned',
        'created_at','updated_at','moderated_by','moderated_at','moderation_note',
        'updated_by','is_published','published_at','published_by']::text[],
      false, ARRAY['is_gym_admin']::text[]),
    ('gym_events_offers_public',
      ARRAY['id','title','description','image_url','event_type','start_date','end_date',
        'is_pinned','created_at']::text[],
      true, ARRAY['status','published','start_date','end_date','Asia/Kolkata']::text[]),
    ('gym_events_offers_admin',
      ARRAY['id','title','description','image_url','event_type','start_date','end_date',
        'status','is_pinned','created_at','updated_at','created_by','updated_by',
        'published_at','published_by','archived_at','archived_by']::text[],
      false, ARRAY['is_gym_admin']::text[])
),
expected_indexes(schema_name, table_name, index_name) AS (
  VALUES
    ('public','gym_feedback','gym_feedback_moderation_queue_idx'),
    ('public','gym_feedback','gym_feedback_public_order_idx'),
    ('gym_management_private','gym_feedback_rate_limits','gym_feedback_rate_limits_window_idx'),
    ('public','gym_events_offers','gym_events_offers_public_active_idx'),
    ('public','gym_events_offers','gym_events_offers_admin_filter_idx')
),
expected_constraints(schema_name, table_name, constraint_name) AS (
  VALUES
    ('public','gym_feedback','gym_feedback_pkey'),
    ('public','gym_feedback','gym_feedback_name_check'),
    ('public','gym_feedback','gym_feedback_message_check'),
    ('public','gym_feedback','gym_feedback_rating_check'),
    ('public','gym_feedback','gym_feedback_status_check'),
    ('public','gym_feedback','gym_feedback_moderation_note_check'),
    ('public','gym_feedback','gym_feedback_moderation_timestamp_check'),
    ('public','gym_feedback','gym_feedback_pin_visibility_check'),
    ('public','gym_feedback','gym_feedback_publish_visibility_check'),
    ('public','gym_feedback','gym_feedback_moderated_by_fkey'),
    ('public','gym_feedback','gym_feedback_updated_by_fkey'),
    ('public','gym_feedback','gym_feedback_published_by_fkey'),
    ('gym_management_private','gym_feedback_rate_limits','gym_feedback_rate_limits_fingerprint_check'),
    ('gym_management_private','gym_feedback_rate_limits','gym_feedback_rate_limits_request_count_check'),
    ('gym_management_private','gym_feedback_rate_limits','gym_feedback_rate_limits_pkey'),
    ('public','gym_events_offers','gym_events_offers_pkey'),
    ('public','gym_events_offers','gym_events_offers_title_check'),
    ('public','gym_events_offers','gym_events_offers_description_check'),
    ('public','gym_events_offers','gym_events_offers_image_url_check'),
    ('public','gym_events_offers','gym_events_offers_event_type_check'),
    ('public','gym_events_offers','gym_events_offers_status_check'),
    ('public','gym_events_offers','gym_events_offers_dates_check'),
    ('public','gym_events_offers','gym_events_offers_publication_state_check'),
    ('public','gym_events_offers','gym_events_offers_archive_state_check'),
    ('public','gym_events_offers','gym_events_offers_pin_state_check'),
    ('public','gym_events_offers','gym_events_offers_created_by_fkey'),
    ('public','gym_events_offers','gym_events_offers_updated_by_fkey'),
    ('public','gym_events_offers','gym_events_offers_published_by_fkey'),
    ('public','gym_events_offers','gym_events_offers_archived_by_fkey')
),
checks(check_name, status, details) AS (
  -- Tables and columns, including exact PostgreSQL data types.
  SELECT 'Table: '||e.schema_name||'.'||e.table_name,
    CASE WHEN c.oid IS NOT NULL AND c.relkind IN ('r','p') THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('relation_kind',c.relkind,'owner',
      CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.pg_get_userbyid(c.relowner) END)
  FROM expected_tables e
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name

  UNION ALL
  SELECT 'Column: '||e.schema_name||'.'||e.table_name||'.'||e.column_name,
    CASE WHEN c.oid IS NULL OR a.attnum IS NULL THEN 'FAIL'
         WHEN pg_catalog.format_type(a.atttypid,a.atttypmod)=e.expected_type THEN 'PASS'
         ELSE 'FAIL' END,
    jsonb_build_object('expected_type',e.expected_type,
      'actual_type',CASE WHEN a.attnum IS NULL THEN NULL
                         ELSE pg_catalog.format_type(a.atttypid,a.atttypmod) END)
  FROM expected_columns e
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name
  LEFT JOIN pg_catalog.pg_attribute a
    ON a.attrelid=c.oid AND a.attname=e.column_name AND a.attnum>0 AND NOT a.attisdropped

  -- RLS is required on every feature table.
  UNION ALL
  SELECT 'RLS enabled: '||e.schema_name||'.'||e.table_name,
    CASE WHEN c.oid IS NOT NULL AND c.relrowsecurity THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('enabled',coalesce(c.relrowsecurity,false),
                       'forced',coalesce(c.relforcerowsecurity,false))
  FROM expected_tables e
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name

  -- Views: exact column shape, security_invoker mode, and visibility predicates.
  UNION ALL
  SELECT 'View shape/security: public.'||e.view_name,
    CASE WHEN c.oid IS NULL OR c.relkind<>'v' THEN 'FAIL'
         WHEN actual.columns=e.expected_columns
          AND (coalesce(c.reloptions,'{}'::text[]) @> ARRAY['security_invoker=true'])
              = e.expected_invoker
          AND coalesce(c.reloptions,'{}'::text[]) @> ARRAY['security_barrier=true']
          AND coalesce(pg_catalog.pg_get_viewdef(c.oid,true),'') ILIKE ALL (
            SELECT '%'||predicate||'%' FROM unnest(e.required_predicates) AS required(predicate)
          )
         THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object(
      'exists',c.oid IS NOT NULL,
      'actual_columns',actual.columns,
      'expected_columns',e.expected_columns,
      'security_barrier',coalesce(c.reloptions,'{}'::text[]) @> ARRAY['security_barrier=true'],
      'security_invoker',coalesce(c.reloptions,'{}'::text[]) @> ARRAY['security_invoker=true'],
      'view_definition',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.pg_get_viewdef(c.oid,true) END)
  FROM expected_views e
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname='public'
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.view_name
  LEFT JOIN LATERAL (
    SELECT array_agg(a.attname::text ORDER BY a.attnum) AS columns
    FROM pg_catalog.pg_attribute a
    WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
  ) actual ON true

  -- Expected indexes must exist and be ready/valid. Definitions are included for review.
  UNION ALL
  SELECT 'Index: '||e.schema_name||'.'||e.index_name,
    CASE WHEN i.indexrelid IS NOT NULL AND i.indisvalid AND i.indisready THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('table',e.schema_name||'.'||e.table_name,
      'valid',coalesce(i.indisvalid,false),'ready',coalesce(i.indisready,false),
      'definition',CASE WHEN ic.oid IS NULL THEN NULL ELSE pg_catalog.pg_get_indexdef(ic.oid) END)
  FROM expected_indexes e
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
  LEFT JOIN pg_catalog.pg_class t ON t.relnamespace=n.oid AND t.relname=e.table_name
  LEFT JOIN pg_catalog.pg_class ic ON ic.relnamespace=n.oid AND ic.relname=e.index_name AND ic.relkind='i'
  LEFT JOIN pg_catalog.pg_index i ON i.indexrelid=ic.oid AND i.indrelid=t.oid

  -- Named check and primary-key constraints created by the feature migrations.
  UNION ALL
  SELECT 'Constraint: '||e.schema_name||'.'||e.table_name||'.'||e.constraint_name,
    CASE WHEN co.oid IS NULL THEN 'FAIL' ELSE 'PASS' END,
    jsonb_build_object('definition',CASE WHEN co.oid IS NULL THEN NULL
                                         ELSE pg_catalog.pg_get_constraintdef(co.oid,true) END,
                       'validated',co.convalidated)
  FROM expected_constraints e
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
  LEFT JOIN pg_catalog.pg_class t ON t.relnamespace=n.oid AND t.relname=e.table_name
  LEFT JOIN pg_catalog.pg_constraint co ON co.conrelid=t.oid AND co.conname=e.constraint_name

  -- Triggers and their attached functions.
  UNION ALL
  SELECT 'Trigger: public.gym_feedback_touch_updated_at',
    CASE WHEN tr.oid IS NOT NULL AND p.oid IS NOT NULL THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('definition',CASE WHEN tr.oid IS NULL THEN NULL
                                         ELSE pg_catalog.pg_get_triggerdef(tr.oid,true) END,
                       'function_signature',p.oid::pg_catalog.regprocedure)
  FROM (SELECT 1) seed
  LEFT JOIN pg_catalog.pg_trigger tr ON tr.tgname='gym_feedback_touch_updated_at' AND tr.tgrelid=pg_catalog.to_regclass('public.gym_feedback') AND NOT tr.tgisinternal
  LEFT JOIN pg_catalog.pg_class t ON t.oid=tr.tgrelid
  LEFT JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace AND n.nspname='public'
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=tr.tgfoid AND n.nspname='public' AND t.relname='gym_feedback'

  UNION ALL
  SELECT 'Trigger: public.gym_events_offers_touch_updated_at',
    CASE WHEN tr.oid IS NOT NULL AND p.oid IS NOT NULL THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('definition',CASE WHEN tr.oid IS NULL THEN NULL
                                         ELSE pg_catalog.pg_get_triggerdef(tr.oid,true) END,
                       'function_signature',p.oid::pg_catalog.regprocedure)
  FROM (SELECT 1) seed
  LEFT JOIN pg_catalog.pg_trigger tr ON tr.tgname='gym_events_offers_touch_updated_at' AND tr.tgrelid=pg_catalog.to_regclass('public.gym_events_offers') AND NOT tr.tgisinternal
  LEFT JOIN pg_catalog.pg_class t ON t.oid=tr.tgrelid
  LEFT JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace AND n.nspname='public'
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=tr.tgfoid AND n.nspname='public' AND t.relname='gym_events_offers'

  -- Public/admin policies and their row predicates.
  UNION ALL
  SELECT 'RLS policy: gym_feedback_public_read_approved',
    CASE WHEN p.policyname IS NOT NULL AND p.cmd='SELECT'
      AND p.roles @> ARRAY['anon','authenticated']::name[]
      AND p.qual ILIKE '%status = ''approved''%'
      AND p.qual ILIKE '%public_consent%'
      AND p.qual ILIKE '%is_published%' THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('roles',p.roles,'command',p.cmd,'using',p.qual,'with_check',p.with_check)
  FROM (SELECT schemaname,tablename,policyname,roles,cmd,qual,with_check
        FROM pg_catalog.pg_policies
        WHERE schemaname='public' AND tablename='gym_feedback'
          AND policyname='gym_feedback_public_read_approved') p
  RIGHT JOIN (SELECT 1) seed ON true

  UNION ALL
  SELECT 'RLS policy: gym_feedback_admin_all',
    CASE WHEN p.policyname IS NOT NULL AND p.cmd='ALL'
      AND p.roles @> ARRAY['authenticated']::name[]
      AND p.qual ILIKE '%is_gym_admin%'
      AND p.with_check ILIKE '%is_gym_admin%' THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('roles',p.roles,'command',p.cmd,'using',p.qual,'with_check',p.with_check)
  FROM (SELECT * FROM pg_catalog.pg_policies
        WHERE schemaname='public' AND tablename='gym_feedback'
          AND policyname='gym_feedback_admin_all') p
  RIGHT JOIN (SELECT 1) seed ON true

  UNION ALL
  SELECT 'RLS policy: gym_events_offers_public_read_active',
    CASE WHEN p.policyname IS NOT NULL AND p.cmd='SELECT'
      AND p.roles @> ARRAY['anon','authenticated']::name[]
      AND p.qual ILIKE '%status = ''published''%'
      AND p.qual ILIKE '%start_date%' AND p.qual ILIKE '%end_date%'
      AND p.qual ILIKE '%Asia/Kolkata%' THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('roles',p.roles,'command',p.cmd,'using',p.qual,'with_check',p.with_check)
  FROM (SELECT * FROM pg_catalog.pg_policies
        WHERE schemaname='public' AND tablename='gym_events_offers'
          AND policyname='gym_events_offers_public_read_active') p
  RIGHT JOIN (SELECT 1) seed ON true

  UNION ALL
  SELECT 'RLS policy: gym_events_offers_admin_all',
    CASE WHEN p.policyname IS NOT NULL AND p.cmd='ALL'
      AND p.roles @> ARRAY['authenticated']::name[]
      AND p.qual ILIKE '%is_gym_admin%'
      AND p.with_check ILIKE '%is_gym_admin%' THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('roles',p.roles,'command',p.cmd,'using',p.qual,'with_check',p.with_check)
  FROM (SELECT * FROM pg_catalog.pg_policies
        WHERE schemaname='public' AND tablename='gym_events_offers'
          AND policyname='gym_events_offers_admin_all') p
  RIGHT JOIN (SELECT 1) seed ON true

  -- PostgreSQL combines permissive policies with OR. Ensure no extra policy
  -- can widen public or authenticated non-admin reads beyond the expected rules.
  UNION ALL
  SELECT 'No unexpected permissive feedback read policies',
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies p
      WHERE p.schemaname='public' AND p.tablename='gym_feedback'
        AND p.permissive='PERMISSIVE' AND p.cmd IN ('SELECT','ALL')
        AND p.roles && ARRAY['public','anon','authenticated']::name[]
        AND p.policyname NOT IN ('gym_feedback_public_read_approved','gym_feedback_admin_all')
    ) THEN 'PASS' ELSE 'FAIL' END,
    coalesce((SELECT jsonb_agg(jsonb_build_object('policy',p.policyname,'roles',p.roles,
      'command',p.cmd,'using',p.qual,'with_check',p.with_check))
      FROM pg_catalog.pg_policies p
      WHERE p.schemaname='public' AND p.tablename='gym_feedback'
        AND p.permissive='PERMISSIVE' AND p.cmd IN ('SELECT','ALL')
        AND p.roles && ARRAY['public','anon','authenticated']::name[]
        AND p.policyname NOT IN ('gym_feedback_public_read_approved','gym_feedback_admin_all')),
      '[]'::jsonb)

  UNION ALL
  SELECT 'No unexpected permissive events read policies',
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies p
      WHERE p.schemaname='public' AND p.tablename='gym_events_offers'
        AND p.permissive='PERMISSIVE' AND p.cmd IN ('SELECT','ALL')
        AND p.roles && ARRAY['public','anon','authenticated']::name[]
        AND p.policyname NOT IN ('gym_events_offers_public_read_active','gym_events_offers_admin_all')
    ) THEN 'PASS' ELSE 'FAIL' END,
    coalesce((SELECT jsonb_agg(jsonb_build_object('policy',p.policyname,'roles',p.roles,
      'command',p.cmd,'using',p.qual,'with_check',p.with_check))
      FROM pg_catalog.pg_policies p
      WHERE p.schemaname='public' AND p.tablename='gym_events_offers'
        AND p.permissive='PERMISSIVE' AND p.cmd IN ('SELECT','ALL')
        AND p.roles && ARRAY['public','anon','authenticated']::name[]
        AND p.policyname NOT IN ('gym_events_offers_public_read_active','gym_events_offers_admin_all')),
      '[]'::jsonb)

  -- Table/view grants for anon, authenticated, service_role and PUBLIC. Service-role view access is reported for review.
  UNION ALL
  SELECT 'Feedback public view grants',
    CASE WHEN pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback_public'),'SELECT')
      AND pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback_public'),'SELECT')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='SELECT'
      ) THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('anon_select',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback_public'),'SELECT'),
      'authenticated_select',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback_public'),'SELECT'),
      'service_role_select',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback_public'),'SELECT'),
      'public_select',EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='SELECT'))
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname='gym_feedback_public' AND c.relkind='v'

  UNION ALL
  SELECT 'Feedback admin view grants',
    CASE WHEN pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback_admin'),'SELECT')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback_admin'),'SELECT')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='SELECT')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('authenticated_select',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback_admin'),'SELECT'),
      'anon_select',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback_admin'),'SELECT'),
      'service_role_select',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback_admin'),'SELECT'))
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname='gym_feedback_admin' AND c.relkind='v'

  UNION ALL
  SELECT 'Events public view grants',
    CASE WHEN pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers_public'),'SELECT')
      AND pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers_public'),'SELECT')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='SELECT')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('anon_select',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers_public'),'SELECT'),
      'authenticated_select',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers_public'),'SELECT'),
      'service_role_select',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers_public'),'SELECT'))
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname='gym_events_offers_public' AND c.relkind='v'

  UNION ALL
  SELECT 'Events admin view grants',
    CASE WHEN pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers_admin'),'SELECT')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers_admin'),'SELECT')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='SELECT')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('authenticated_select',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers_admin'),'SELECT'),
      'anon_select',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers_admin'),'SELECT'),
      'service_role_select',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers_admin'),'SELECT'))
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname='gym_events_offers_admin' AND c.relkind='v'

  -- Events base-table column grants: public fields only for anon; no service-role grant.
  UNION ALL
  SELECT 'Events base-table column grants',
    CASE WHEN pg_catalog.has_column_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers'),'title','SELECT')
      AND pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'title','SELECT')
      AND NOT pg_catalog.has_column_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers'),'created_by','SELECT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'SELECT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'INSERT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'UPDATE')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'DELETE')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('anon_title_select',pg_catalog.has_column_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers'),'title','SELECT'),
      'anon_created_by_select',pg_catalog.has_column_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers'),'created_by','SELECT'),
      'authenticated_title_select',pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'title','SELECT'),
      'authenticated_insert',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'INSERT'),
      'authenticated_update',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'UPDATE'),
      'authenticated_delete',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'DELETE'),
      'service_role_table_privileges',jsonb_build_object(
        'select',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'SELECT'),
        'insert',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'INSERT'),
        'update',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'UPDATE'),
        'delete',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'DELETE')))

  -- Feedback table access and the insert-only service_role column grant.
  UNION ALL
  SELECT 'Feedback base-table grants',
    CASE WHEN NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'SELECT')
      AND pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'id','SELECT')
      AND NOT pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'message','SELECT')
      AND pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'name','INSERT')
      AND pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'message','INSERT')
      AND pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'rating','INSERT')
      AND pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'public_consent','INSERT')
      AND NOT pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'status','INSERT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'UPDATE')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'DELETE')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('anon_select',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'SELECT'),
      'authenticated_id_select',pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'id','SELECT'),
      'authenticated_message_select',pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'message','SELECT'),
      'service_role_insert_name',pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'name','INSERT'),
      'service_role_insert_status',pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'status','INSERT'),
      'authenticated_update',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'UPDATE'),
      'authenticated_delete',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'DELETE'))

  -- Feedback rate-limit table is private; the service_role must use the restricted function, not table access.
  UNION ALL
  SELECT 'Feedback rate-limit table grants',
    CASE WHEN NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'SELECT')
      AND NOT pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'SELECT')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'INSERT')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'UPDATE')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'DELETE')
      AND NOT pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'INSERT')
      AND NOT pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'UPDATE')
      AND NOT pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'DELETE')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'SELECT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'INSERT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'UPDATE')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'DELETE')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('anon_select',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'SELECT'),
      'authenticated_select',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'SELECT'),
      'service_role_select',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('gym_management_private.gym_feedback_rate_limits'),'SELECT'))

  -- Rate limiter must be SECURITY DEFINER, fixed search_path, service_role-only EXECUTE.
  UNION ALL
  SELECT 'Feedback rate-limit function security/grants',
    CASE WHEN p.oid IS NOT NULL AND p.prosecdef
      AND p.proconfig @> ARRAY['search_path=""']::text[]
      AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')
      AND pg_catalog.pg_get_functiondef(p.oid) ILIKE '%request_total <= 5%'
      AND pg_catalog.pg_get_functiondef(p.oid) ILIKE '%window_start < bucket - interval ''7 days''%'
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('signature',p.oid::pg_catalog.regprocedure,'security_definer',p.prosecdef,
      'settings',p.proconfig,
      'service_role_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') END,
      'anon_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') END,
      'authenticated_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') END,
      'public_execute',CASE WHEN p.oid IS NULL THEN NULL ELSE EXISTS (
        SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') END,
      'definition',pg_catalog.pg_get_functiondef(p.oid))
  FROM (SELECT pg_catalog.to_regprocedure('public.consume_gym_feedback_submission_limit(text)')::oid AS oid) x
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=x.oid

  -- Trigger functions should not be directly executable by API roles.
  UNION ALL
  SELECT 'Trigger function grants: '||f.signature,
    CASE WHEN p.oid IS NOT NULL
      AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('signature',p.oid::pg_catalog.regprocedure,'anon_execute',
      CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') END,
      'authenticated_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') END,
      'service_role_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') END)
  FROM (VALUES ('public.gym_feedback_touch_updated_at()'::text),
               ('public.gym_events_offers_touch_updated_at()'::text)) f(signature)
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(f.signature)::oid

  -- Authenticated admin feedback operations require column updates and row-level admin policy.
  UNION ALL
  SELECT 'Feedback authenticated admin grants',
    CASE WHEN pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'id','SELECT')
      AND pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'DELETE')
      AND NOT pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'INSERT')
      AND (SELECT bool_and(pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),column_name,'UPDATE'))
           FROM unnest(ARRAY['name','message','rating','public_consent','status','is_pinned',
             'moderated_by','moderated_at','moderation_note','updated_by','is_published',
             'published_at','published_by']::text[]) column_name)
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('select_id',pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'id','SELECT'),
      'delete',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'DELETE'),
      'insert',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),'INSERT'),
      'all_moderation_updates',(
        SELECT bool_and(pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),column_name,'UPDATE'))
        FROM unnest(ARRAY['name','message','rating','public_consent','status','is_pinned',
          'moderated_by','moderated_at','moderation_note','updated_by','is_published',
          'published_at','published_by']::text[]) column_name)
      )

  UNION ALL
  SELECT 'Events authenticated admin grants',
    CASE WHEN pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'id','SELECT')
      AND pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'DELETE')
      AND (SELECT bool_and(pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'INSERT'))
           FROM unnest(ARRAY['title','description','image_url','event_type','start_date','end_date',
             'status','is_pinned','created_by','updated_by','published_at','published_by',
             'archived_at','archived_by']::text[]) column_name)
      AND (SELECT bool_and(pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'UPDATE'))
           FROM unnest(ARRAY['title','description','image_url','event_type','start_date','end_date',
             'status','is_pinned','updated_by','published_at','published_by','archived_at',
             'archived_by']::text[]) column_name)
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('select_id',pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'id','SELECT'),
      'delete',pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),'DELETE'),
      'all_insert_columns',(
        SELECT bool_and(pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'INSERT'))
        FROM unnest(ARRAY['title','description','image_url','event_type','start_date','end_date',
          'status','is_pinned','created_by','updated_by','published_at','published_by',
          'archived_at','archived_by']::text[]) column_name),
      'all_update_columns',(
        SELECT bool_and(pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'UPDATE'))
        FROM unnest(ARRAY['title','description','image_url','event_type','start_date','end_date',
          'status','is_pinned','updated_by','published_at','published_by','archived_at',
          'archived_by']::text[]) column_name))

  UNION ALL
  SELECT 'No direct anonymous writes to feedback',
    CASE WHEN NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'INSERT')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'UPDATE')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'DELETE')
      AND NOT pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'TRUNCATE')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('insert',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'INSERT'),
      'update',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'UPDATE'),
      'delete',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'DELETE'),
      'truncate',pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('public.gym_feedback'),'TRUNCATE'))

  UNION ALL
  SELECT 'No PUBLIC grants on feature base tables',
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM expected_tables e
      JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
      JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name
      CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
      WHERE acl.grantee=0
    ) AND NOT EXISTS (
      SELECT 1 FROM expected_tables e
      JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
      JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name
      JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
      CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) acl
      WHERE acl.grantee=0
    ) THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('public_has_any_base_table_grant',EXISTS (
      SELECT 1 FROM expected_tables e
      JOIN pg_catalog.pg_namespace n ON n.nspname=e.schema_name
      JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name
      CROSS JOIN LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) acl
      WHERE acl.grantee=0
    ))
  UNION ALL
  SELECT 'Authenticated feedback base-table field restriction',
    CASE WHEN (SELECT bool_and(NOT pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),column_name,'SELECT'))
      FROM unnest(ARRAY['name','message','rating','public_consent','status','is_pinned','created_at',
        'updated_at','moderated_by','moderated_at','moderation_note','updated_by','is_published',
        'published_at','published_by']::text[]) column_name)
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('non_id_fields_selectable',(
      SELECT array_agg(column_name ORDER BY column_name)
      FROM unnest(ARRAY['name','message','rating','public_consent','status','is_pinned','created_at',
        'updated_at','moderated_by','moderated_at','moderation_note','updated_by','is_published',
        'published_at','published_by']::text[]) column_name
      WHERE pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_feedback'),column_name,'SELECT')))

  UNION ALL
  SELECT 'Service-role feedback insert-only access',
    CASE WHEN NOT pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'SELECT')
      AND NOT pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'id','INSERT')
      AND NOT pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'status','INSERT')
      AND NOT pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'is_pinned','UPDATE')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'DELETE')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'UPDATE')
      AND (SELECT bool_and(pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),column_name,'INSERT'))
        FROM unnest(ARRAY['name','message','rating','public_consent']::text[]) column_name)
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('insert_public_fields',(
      SELECT bool_and(pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),column_name,'INSERT'))
      FROM unnest(ARRAY['name','message','rating','public_consent']::text[]) column_name),
      'select_any_column',pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'SELECT'),
      'insert_id',pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'id','INSERT'),
      'select_id',pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'id','SELECT'),
      'insert_status',pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'status','INSERT'),
      'update_is_pinned',pg_catalog.has_column_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'is_pinned','UPDATE'),
      'update_table',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'UPDATE'),
      'delete_table',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_feedback'),'DELETE'))

  UNION ALL
  SELECT 'Events public column allowlist',
    CASE WHEN (SELECT bool_and(pg_catalog.has_column_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'SELECT'))
        FROM unnest(ARRAY['id','title','description','image_url','event_type','start_date','end_date','status','is_pinned','created_at']::text[]) column_name)
      AND (SELECT bool_and(pg_catalog.has_column_privilege('authenticated',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'SELECT'))
        FROM unnest(ARRAY['id','title','description','image_url','event_type','start_date','end_date','status','is_pinned','created_at']::text[]) column_name)
      AND (SELECT bool_and(NOT pg_catalog.has_column_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'SELECT'))
        FROM unnest(ARRAY['updated_at','created_by','updated_by','published_at','published_by',
          'archived_at','archived_by']::text[] ) column_name)
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('metadata_columns_visible',(
      SELECT array_agg(column_name ORDER BY column_name)
      FROM unnest(ARRAY['updated_at','created_by','updated_by','published_at','published_by',
        'archived_at','archived_by']::text[]) column_name
      WHERE pg_catalog.has_column_privilege('anon',pg_catalog.to_regclass('public.gym_events_offers'),column_name,'SELECT')))

  UNION ALL
  SELECT 'No service-role direct access to events base table',
    CASE WHEN NOT pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'SELECT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'INSERT')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'UPDATE')
      AND NOT pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'DELETE')
      AND NOT pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'INSERT')
      AND NOT pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'UPDATE')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('select_any_column',pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'SELECT'),
      'insert_any_column',pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'INSERT'),
      'update_any_column',pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'UPDATE'),
      'insert_table',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'INSERT'),
      'update_table',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'UPDATE'),
      'delete_table',pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('public.gym_events_offers'),'DELETE'))
  UNION ALL
  SELECT 'Service-role SELECT on feature views',
    CASE WHEN coalesce(bool_or(pg_catalog.has_table_privilege('service_role',c.oid,'SELECT')),false)
      THEN 'WARN' ELSE 'PASS' END,
    jsonb_agg(jsonb_build_object('view',v.view_name,
      'service_role_select',coalesce(pg_catalog.has_table_privilege('service_role',c.oid,'SELECT'),false))
      ORDER BY v.view_name)
  FROM (VALUES ('gym_feedback_public'::text),('gym_feedback_admin'),
               ('gym_events_offers_public'),('gym_events_offers_admin')) v(view_name)
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname='public'
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=v.view_name AND c.relkind='v'
  UNION ALL
  SELECT 'Replay-protection table exists', CASE WHEN pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays') IS NOT NULL THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('relation',pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays'),'migration','202611280001_gym_feedback_turnstile_replay.sql')
  UNION ALL
  SELECT 'Replay-protection table RLS', CASE WHEN coalesce(c.relrowsecurity,false) THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('relation',c.oid::regclass,'rls_enabled',coalesce(c.relrowsecurity,false))
  FROM (SELECT pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays') AS oid) t
  LEFT JOIN pg_catalog.pg_class c ON c.oid=t.oid
  UNION ALL
  SELECT 'Replay token_digest primary key', CASE WHEN c.oid IS NOT NULL AND EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_attribute a ON a.attrelid=con.conrelid AND a.attname='token_digest' AND a.attnum>0 AND NOT a.attisdropped
      WHERE con.conrelid=c.oid AND con.contype='p' AND con.conkey=ARRAY[a.attnum]::smallint[]
    ) THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('relation',c.oid::regclass,'primary_keys',coalesce((SELECT jsonb_agg(pg_catalog.pg_get_constraintdef(con.oid)) FROM pg_catalog.pg_constraint con WHERE con.conrelid=c.oid AND con.contype='p'),'[]'::jsonb))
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
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('relation',c.oid::regclass,'anon_select',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.has_table_privilege('anon',c.oid,'SELECT') END,'authenticated_select',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.has_table_privilege('authenticated',c.oid,'SELECT') END,'service_role_select',CASE WHEN c.oid IS NULL THEN NULL ELSE pg_catalog.has_table_privilege('service_role',c.oid,'SELECT') END)
  FROM (SELECT pg_catalog.to_regclass('gym_management_private.gym_feedback_turnstile_replays') AS oid) t
  LEFT JOIN pg_catalog.pg_class c ON c.oid=t.oid
  UNION ALL
  SELECT 'Replay claim function service_role-only execution', CASE WHEN p.oid IS NOT NULL
      AND coalesce(pg_catalog.has_function_privilege(pg_catalog.to_regrole('service_role'),p.oid,'EXECUTE'),false)
      AND NOT coalesce(pg_catalog.has_function_privilege(pg_catalog.to_regrole('anon'),p.oid,'EXECUTE'),false)
      AND NOT coalesce(pg_catalog.has_function_privilege(pg_catalog.to_regrole('authenticated'),p.oid,'EXECUTE'),false)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')
      THEN 'PASS' ELSE 'FAIL' END,
    jsonb_build_object('signature',p.oid::regprocedure,'service_role_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege(pg_catalog.to_regrole('service_role'),p.oid,'EXECUTE') END,'anon_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege(pg_catalog.to_regrole('anon'),p.oid,'EXECUTE') END,'authenticated_execute',CASE WHEN p.oid IS NULL THEN false ELSE pg_catalog.has_function_privilege(pg_catalog.to_regrole('authenticated'),p.oid,'EXECUTE') END,'public_execute',CASE WHEN p.oid IS NULL THEN false ELSE EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE') END)
  FROM (SELECT pg_catalog.to_regprocedure('public.claim_gym_feedback_turnstile_token(text)')::oid AS oid) f
  LEFT JOIN pg_catalog.pg_proc p ON p.oid=f.oid
  -- Migration history is informational only; absence is WARN, never FAIL by itself.
  UNION ALL
  SELECT 'Migration history availability',
    CASE WHEN pg_catalog.to_regclass('supabase_migrations.schema_migrations') IS NULL THEN 'WARN' ELSE 'PASS' END,
    jsonb_build_object('relation',pg_catalog.to_regclass('supabase_migrations.schema_migrations'),
      'note',CASE WHEN pg_catalog.to_regclass('supabase_migrations.schema_migrations') IS NULL
        THEN 'No standard history relation found; this is not a failure. Verify migration state from objects above.'
        ELSE 'History relation exists; compare its recorded versions with the verified object state.' END)
)
SELECT check_name, status, details
FROM checks
ORDER BY CASE status WHEN 'FAIL' THEN 1 WHEN 'WARN' THEN 2 ELSE 3 END, check_name;
