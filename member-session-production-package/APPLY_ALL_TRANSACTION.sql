-- Fitness Point Dude member-session release bundle. Original migration statements are preserved byte-for-byte.
BEGIN;

-- BEGIN ORIGINAL FILE: 202612070001_gym_member_sessions.sql
-- Server-side session store for the member portal.
-- The browser cookie is a random opaque value. The application must pass only
-- its keyed HMAC digest here, and must encrypt the Supabase access/refresh token
-- envelope before calling these functions. This database never stores either
-- the raw cookie or plaintext Auth tokens.
-- Required application order:
--   1. 202611230001_gym_admin_scaling.sql (creates gym_management_private)
--   2. 202611260001_gym_portal_and_audit.sql (adds gym_members.auth_user_id
--      and the member-account mapping/security functions used below)
--   3. 202612070001_gym_member_sessions.sql (server-side member session store)
--   4. 202612070002_gym_member_login_lookup.sql (phone-to-Auth lookup used by
--      the login endpoint)

create table gym_management_private.gym_member_sessions (
  session_digest text not null
    constraint gym_member_sessions_pkey primary key
    check (session_digest ~ '^[0-9a-f]{64}$'),
  member_id uuid not null references public.gym_members(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  encrypted_token_envelope bytea not null
    check (pg_catalog.octet_length(encrypted_token_envelope) between 42 and 16384),
  created_at timestamptz not null,
  last_used_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  token_version bigint not null default 0 check (token_version >= 0),
  refresh_lease_until timestamptz,
  refresh_lease_id uuid,
  constraint gym_member_sessions_refresh_lease_pair_check
    check ((refresh_lease_until is null) = (refresh_lease_id is null)),
  constraint gym_member_sessions_time_order_check
    check (created_at <= last_used_at and expires_at > created_at),
  constraint gym_member_sessions_revocation_check
    check (revoked_at is null or revoked_at >= created_at)
);

comment on table gym_management_private.gym_member_sessions is
  'Server-only member sessions. session_digest is an application-keyed HMAC of the opaque cookie; encrypted_token_envelope is authenticated ciphertext.';
comment on column gym_management_private.gym_member_sessions.encrypted_token_envelope is
  'Application-encrypted Supabase token envelope only; access and refresh tokens must never be stored in plaintext.';

create index gym_member_sessions_expiry_idx
  on gym_management_private.gym_member_sessions (expires_at);
create index gym_member_sessions_auth_active_idx
  on gym_management_private.gym_member_sessions (auth_user_id, created_at desc)
  where revoked_at is null;
create unique index gym_member_sessions_refresh_lease_id_unique
  on gym_management_private.gym_member_sessions (refresh_lease_id)
  where refresh_lease_id is not null;

alter table gym_management_private.gym_member_sessions enable row level security;
revoke all on table gym_management_private.gym_member_sessions
  from PUBLIC, anon, authenticated, service_role;

create function public.create_gym_member_session(
  p_session_digest text,
  p_member_id uuid,
  p_auth_user_id uuid,
  p_encrypted_token_envelope bytea,
  p_expires_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  inserted_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_member_id is null or p_auth_user_id is null
     or p_encrypted_token_envelope is null
      or pg_catalog.octet_length(p_encrypted_token_envelope) not between 42 and 16384
     or p_expires_at is null
     or p_expires_at <= session_time
     or p_expires_at > session_time + interval '30 days' then
    raise exception 'Invalid member session' using errcode = '22023';
  end if;

  insert into gym_management_private.gym_member_sessions as existing
    (session_digest, member_id, auth_user_id, encrypted_token_envelope,
     created_at, last_used_at, expires_at)
  select p_session_digest, m.id, m.auth_user_id, p_encrypted_token_envelope,
         session_time, session_time, p_expires_at
  from public.gym_members m
  where m.id = p_member_id
    and m.auth_user_id = p_auth_user_id
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date)
  on conflict (session_digest) do nothing;

  get diagnostics inserted_rows = row_count;
  return inserted_rows = 1;
end;
$$;
revoke all on function public.create_gym_member_session(text, uuid, uuid, bytea, timestamptz)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.create_gym_member_session(text, uuid, uuid, bytea, timestamptz)
  to service_role;

create function public.resolve_gym_member_session(p_session_digest text)
returns table (
  member_id uuid,
  auth_user_id uuid,
  encrypted_token_envelope bytea,
  expires_at timestamptz,
  token_version bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  return query
  update gym_management_private.gym_member_sessions s
  set last_used_at = session_time
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date)
  returning s.member_id, s.auth_user_id, s.encrypted_token_envelope,
            s.expires_at, s.token_version;
end;
$$;
revoke all on function public.resolve_gym_member_session(text)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.resolve_gym_member_session(text)
  to service_role;

create function public.rotate_gym_member_session(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_encrypted_token_envelope bytea
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_encrypted_token_envelope is null
      or p_lease_id is null
      or pg_catalog.octet_length(p_encrypted_token_envelope) not between 42 and 16384 then
    raise exception 'Invalid member session rotation' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set encrypted_token_envelope = p_encrypted_token_envelope,
      token_version = s.token_version + 1,
      last_used_at = session_time,
      refresh_lease_until = null,
      refresh_lease_id = null
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.refresh_lease_id = p_lease_id
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_lease_until > session_time
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  to service_role;

-- A short database lease prevents two application instances from refreshing
-- the same single-use Supabase refresh token at the same time.
create function public.claim_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_lease_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  claimed_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
      or p_lease_id is null
      or p_lease_seconds is null or p_lease_seconds < 5 or p_lease_seconds > 30 then
    raise exception 'Invalid member session refresh lease' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set refresh_lease_until = session_time + (p_lease_seconds * interval '1 second'),
      refresh_lease_id = p_lease_id
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and (s.refresh_lease_until is null or s.refresh_lease_until <= session_time)
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics claimed_rows = row_count;
  return claimed_rows = 1;
end;
$$;
revoke all on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  to service_role;

create function public.release_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  released_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_lease_until = null,
      refresh_lease_id = null
  where session_digest = p_session_digest
    and token_version = p_expected_token_version
    and refresh_lease_id = p_lease_id
    and revoked_at is null
    and refresh_lease_until > pg_catalog.clock_timestamp();

  get diagnostics released_rows = row_count;
  return released_rows = 1;
end;
$$;
revoke all on function public.release_gym_member_session_refresh(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.release_gym_member_session_refresh(text, bigint, uuid)
  to service_role;

create function public.revoke_gym_member_session(p_session_digest text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set revoked_at = pg_catalog.clock_timestamp(),
      refresh_lease_until = null,
      refresh_lease_id = null
  where session_digest = p_session_digest
    and revoked_at is null;

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.revoke_gym_member_session(text)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.revoke_gym_member_session(text)
  to service_role;

create function public.revoke_all_gym_member_sessions_for_auth_user(p_auth_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_auth_user_id is null then
    raise exception 'Auth user is required' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions
  set revoked_at = pg_catalog.clock_timestamp(),
      refresh_lease_until = null,
      refresh_lease_id = null
  where auth_user_id = p_auth_user_id
    and revoked_at is null;

  get diagnostics updated_rows = row_count;
  return updated_rows;
end;
$$;
revoke all on function public.revoke_all_gym_member_sessions_for_auth_user(uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.revoke_all_gym_member_sessions_for_auth_user(uuid)
  to service_role;

create function public.cleanup_expired_gym_member_sessions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  cleanup_time timestamptz := pg_catalog.clock_timestamp();
  deleted_rows integer;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(
    pg_catalog.hashtextextended('gym-member-session-cleanup', 0)
  ) then
    return 0;
  end if;

  delete from gym_management_private.gym_member_sessions s
  where s.session_digest in (
    select expired.session_digest
    from gym_management_private.gym_member_sessions expired
    where expired.revoked_at is not null
       or expired.expires_at <= cleanup_time
       or expired.last_used_at <= cleanup_time - interval '24 hours'
    order by coalesce(expired.revoked_at, expired.expires_at, expired.last_used_at)
    limit 500
  );

  get diagnostics deleted_rows = row_count;
  return deleted_rows;
end;
$$;
revoke all on function public.cleanup_expired_gym_member_sessions()
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.cleanup_expired_gym_member_sessions()
  to service_role;
-- END ORIGINAL FILE: 202612070001_gym_member_sessions.sql

-- BEGIN ORIGINAL FILE: 202612070002_gym_member_login_lookup.sql
-- Narrow server-only lookup needed to map a submitted phone number to the
-- UUID-based internal Supabase Auth email without granting table access.
-- Apply after 202611230001_gym_admin_scaling.sql and
-- 202611260001_gym_portal_and_audit.sql; the release sequence places it after
-- 202612070001_gym_member_sessions.sql.
create function public.resolve_active_gym_member_login(p_phone_e164 text)
returns table (member_id uuid, auth_user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.auth_user_id
  from public.gym_members m
  where p_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'
    and m.phone_e164 = p_phone_e164
    and m.auth_user_id is not null
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (pg_catalog.now() at time zone 'Asia/Kolkata')::date)
    and (
      select pg_catalog.count(*)
      from public.gym_members duplicate_check
      where duplicate_check.phone_e164 = p_phone_e164
    ) = 1;
$$;
revoke all on function public.resolve_active_gym_member_login(text)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.resolve_active_gym_member_login(text)
  to service_role;
-- END ORIGINAL FILE: 202612070002_gym_member_login_lookup.sql

-- BEGIN ORIGINAL FILE: 202612070003_gym_member_session_uncertain_refresh.sql
-- Durable denial for a member session whose single-use Auth refresh outcome is uncertain.
-- Prerequisites: 202612070001_gym_member_sessions.sql and
-- 202612070002_gym_member_login_lookup.sql, after the scaling and gym portal migrations.
-- Apply this migration before deploying code that calls the new RPC or relies on
-- leased sessions being denied. If 001 was already applied, apply this additive
-- upgrade migration; do not rerun or edit 001. Fresh installs apply 001, 002, 003.

alter table gym_management_private.gym_member_sessions
  add column if not exists refresh_uncertain_at timestamptz;

create or replace function public.mark_gym_member_session_refresh_uncertain(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_uncertain_at = coalesce(refresh_uncertain_at, pg_catalog.clock_timestamp())
  where session_digest = p_session_digest
    and token_version = p_expected_token_version
    and refresh_lease_id = p_lease_id
    and refresh_lease_until is not null
    and revoked_at is null;

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.mark_gym_member_session_refresh_uncertain(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.mark_gym_member_session_refresh_uncertain(text, bigint, uuid)
  to service_role;

-- Any outstanding lease is treated as terminally uncertain unless its owner
-- explicitly released it or rotated the session. In particular, an expired
-- lease cannot be reclaimed after a dispatched request may have consumed the
-- single-use refresh token.
create or replace function public.resolve_gym_member_session(p_session_digest text)
returns table (
  member_id uuid,
  auth_user_id uuid,
  encrypted_token_envelope bytea,
  expires_at timestamptz,
  token_version bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  return query
  update gym_management_private.gym_member_sessions s
  set last_used_at = session_time
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and s.refresh_lease_until is null
    and s.refresh_lease_id is null
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date)
  returning s.member_id, s.auth_user_id, s.encrypted_token_envelope,
            s.expires_at, s.token_version;
end;
$$;
revoke all on function public.resolve_gym_member_session(text)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.resolve_gym_member_session(text)
  to service_role;

create or replace function public.claim_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_lease_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  claimed_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null
     or p_lease_seconds is null or p_lease_seconds < 5 or p_lease_seconds > 30 then
    raise exception 'Invalid member session refresh lease' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set refresh_lease_until = session_time + (p_lease_seconds * interval '1 second'),
      refresh_lease_id = p_lease_id
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and s.refresh_lease_until is null
    and s.refresh_lease_id is null
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics claimed_rows = row_count;
  return claimed_rows = 1;
end;
$$;
revoke all on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  to service_role;

create or replace function public.rotate_gym_member_session(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_encrypted_token_envelope bytea
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_encrypted_token_envelope is null
     or p_lease_id is null
     or pg_catalog.octet_length(p_encrypted_token_envelope) not between 42 and 16384 then
    raise exception 'Invalid member session rotation' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set encrypted_token_envelope = p_encrypted_token_envelope,
      token_version = s.token_version + 1,
      last_used_at = session_time,
      refresh_lease_until = null,
      refresh_lease_id = null
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.refresh_lease_id = p_lease_id
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and s.refresh_lease_until > session_time
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  to service_role;

create or replace function public.release_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  released_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_lease_until = null,
      refresh_lease_id = null
  where session_digest = p_session_digest
    and token_version = p_expected_token_version
    and refresh_lease_id = p_lease_id
    and revoked_at is null
    and refresh_uncertain_at is null
    and refresh_lease_until > pg_catalog.clock_timestamp();

  get diagnostics released_rows = row_count;
  return released_rows = 1;
end;
$$;
revoke all on function public.release_gym_member_session_refresh(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.release_gym_member_session_refresh(text, bigint, uuid)
  to service_role;
-- END ORIGINAL FILE: 202612070003_gym_member_session_uncertain_refresh.sql

-- BEGIN ORIGINAL FILE: 202612070004_gym_member_session_rotation_ack.sql
-- Two-phase refresh rotation acknowledgement.
-- Prerequisites: 202612070001_gym_member_sessions.sql,
-- 202612070002_gym_member_login_lookup.sql, and
-- 202612070003_gym_member_session_uncertain_refresh.sql.
-- Apply after those migrations and before deploying code that calls
-- confirm_gym_member_session_refresh. This is an additive upgrade; do not
-- rerun or edit migration 001 or 003. Fresh installs apply 001, 002, 003, 004.

alter table gym_management_private.gym_member_sessions
  add column if not exists last_refresh_lease_id uuid,
  add column if not exists refresh_rotation_pending boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'gym_management_private.gym_member_sessions'::pg_catalog.regclass
      and conname = 'gym_member_sessions_rotation_pending_claim_check'
  ) then
    alter table gym_management_private.gym_member_sessions
      add constraint gym_member_sessions_rotation_pending_claim_check
      check (not refresh_rotation_pending or last_refresh_lease_id is not null);
  end if;
end
$$;

create or replace function public.mark_gym_member_session_refresh_uncertain(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_expected_token_version >= 9223372036854775807
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_uncertain_at = coalesce(refresh_uncertain_at, pg_catalog.clock_timestamp())
  where session_digest = p_session_digest
    and revoked_at is null
    and (
      (token_version = p_expected_token_version
        and refresh_lease_id = p_lease_id
        and refresh_lease_until is not null)
      or
      (token_version = p_expected_token_version + 1
        and last_refresh_lease_id = p_lease_id)
    );

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.mark_gym_member_session_refresh_uncertain(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.mark_gym_member_session_refresh_uncertain(text, bigint, uuid)
  to service_role;

create or replace function public.resolve_gym_member_session(p_session_digest text)
returns table (
  member_id uuid,
  auth_user_id uuid,
  encrypted_token_envelope bytea,
  expires_at timestamptz,
  token_version bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  return query
  update gym_management_private.gym_member_sessions s
  set last_used_at = session_time
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and not s.refresh_rotation_pending
    and s.refresh_lease_until is null
    and s.refresh_lease_id is null
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date)
  returning s.member_id, s.auth_user_id, s.encrypted_token_envelope,
            s.expires_at, s.token_version;
end;
$$;
revoke all on function public.resolve_gym_member_session(text)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.resolve_gym_member_session(text)
  to service_role;

create or replace function public.claim_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_lease_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  claimed_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null
     or p_lease_seconds is null or p_lease_seconds < 5 or p_lease_seconds > 30 then
    raise exception 'Invalid member session refresh lease' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set refresh_lease_until = session_time + (p_lease_seconds * interval '1 second'),
      refresh_lease_id = p_lease_id
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and not s.refresh_rotation_pending
    and s.refresh_lease_until is null
    and s.refresh_lease_id is null
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics claimed_rows = row_count;
  return claimed_rows = 1;
end;
$$;
revoke all on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  to service_role;

create or replace function public.rotate_gym_member_session(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_encrypted_token_envelope bytea
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_expected_token_version >= 9223372036854775807
     or p_encrypted_token_envelope is null
     or p_lease_id is null
     or pg_catalog.octet_length(p_encrypted_token_envelope) not between 42 and 16384 then
    raise exception 'Invalid member session rotation' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set encrypted_token_envelope = p_encrypted_token_envelope,
      token_version = s.token_version + 1,
      last_refresh_lease_id = p_lease_id,
      refresh_rotation_pending = true,
      last_used_at = session_time,
      refresh_lease_until = null,
      refresh_lease_id = null
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.refresh_lease_id = p_lease_id
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and not s.refresh_rotation_pending
    and s.refresh_lease_until > session_time
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  to service_role;

create or replace function public.confirm_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  confirmed_rows integer;
  confirmation_time timestamptz := pg_catalog.clock_timestamp();
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 1
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions s
  set refresh_rotation_pending = false
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.last_refresh_lease_id = p_lease_id
    and s.refresh_rotation_pending
    and s.refresh_uncertain_at is null
    and s.refresh_lease_until is null
    and s.refresh_lease_id is null
    and s.revoked_at is null
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.expires_at > confirmation_time
    and s.last_used_at > confirmation_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (confirmation_time at time zone 'Asia/Kolkata')::date);

  get diagnostics confirmed_rows = row_count;
  return confirmed_rows = 1;
end;
$$;
revoke all on function public.confirm_gym_member_session_refresh(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.confirm_gym_member_session_refresh(text, bigint, uuid)
  to service_role;

create or replace function public.release_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  released_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_lease_until = null,
      refresh_lease_id = null
  where session_digest = p_session_digest
    and token_version = p_expected_token_version
    and refresh_lease_id = p_lease_id
    and revoked_at is null
    and refresh_uncertain_at is null
    and not refresh_rotation_pending
    and refresh_lease_until > pg_catalog.clock_timestamp();

  get diagnostics released_rows = row_count;
  return released_rows = 1;
end;
$$;
revoke all on function public.release_gym_member_session_refresh(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.release_gym_member_session_refresh(text, bigint, uuid)
  to service_role;
-- END ORIGINAL FILE: 202612070004_gym_member_session_rotation_ack.sql

-- BEGIN ORIGINAL FILE: 202612070005_gym_member_session_dispatch_start.sql
-- Serialize lease release against the decision to send a single-use Auth refresh.
-- Prerequisites: migrations 202612070001 through 202612070004, in order.
-- Apply after 004 and before deploying app code that calls the dispatch-start RPC.
-- This additive migration is required whether the earlier session migrations
-- were already applied or are being installed on a fresh database.

alter table gym_management_private.gym_member_sessions
  add column if not exists refresh_dispatch_lease_id uuid;

create or replace function public.mark_gym_member_session_refresh_dispatched(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_dispatch_lease_id = p_lease_id
  where session_digest = p_session_digest
    and token_version = p_expected_token_version
    and refresh_lease_id = p_lease_id
    and refresh_lease_until > pg_catalog.clock_timestamp()
    and refresh_dispatch_lease_id is null
    and refresh_uncertain_at is null
    and not refresh_rotation_pending
    and revoked_at is null;

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.mark_gym_member_session_refresh_dispatched(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.mark_gym_member_session_refresh_dispatched(text, bigint, uuid)
  to service_role;

create or replace function public.mark_gym_member_session_refresh_uncertain(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_expected_token_version >= 9223372036854775807
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_uncertain_at = coalesce(refresh_uncertain_at, pg_catalog.clock_timestamp())
  where session_digest = p_session_digest
    and revoked_at is null
    and (
      (token_version = p_expected_token_version
        and refresh_lease_id = p_lease_id
        and refresh_dispatch_lease_id = p_lease_id)
      or
      (token_version = p_expected_token_version + 1
        and last_refresh_lease_id = p_lease_id)
    );

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.mark_gym_member_session_refresh_uncertain(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.mark_gym_member_session_refresh_uncertain(text, bigint, uuid)
  to service_role;

create or replace function public.claim_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_lease_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  claimed_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null
     or p_lease_seconds is null or p_lease_seconds < 5 or p_lease_seconds > 30 then
    raise exception 'Invalid member session refresh lease' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set refresh_lease_until = session_time + (p_lease_seconds * interval '1 second'),
      refresh_lease_id = p_lease_id,
      refresh_dispatch_lease_id = null
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and not s.refresh_rotation_pending
    and s.refresh_lease_until is null
    and s.refresh_lease_id is null
    and s.refresh_dispatch_lease_id is null
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics claimed_rows = row_count;
  return claimed_rows = 1;
end;
$$;
revoke all on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  to service_role;

create or replace function public.rotate_gym_member_session(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_encrypted_token_envelope bytea
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  updated_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_expected_token_version >= 9223372036854775807
     or p_encrypted_token_envelope is null
     or p_lease_id is null
     or pg_catalog.octet_length(p_encrypted_token_envelope) not between 42 and 16384 then
    raise exception 'Invalid member session rotation' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set encrypted_token_envelope = p_encrypted_token_envelope,
      token_version = s.token_version + 1,
      last_refresh_lease_id = p_lease_id,
      refresh_rotation_pending = true,
      last_used_at = session_time,
      refresh_lease_until = null,
      refresh_lease_id = null,
      refresh_dispatch_lease_id = null
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.refresh_lease_id = p_lease_id
    and s.refresh_dispatch_lease_id = p_lease_id
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and not s.refresh_rotation_pending
    and s.refresh_lease_until > session_time
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;
revoke all on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.rotate_gym_member_session(text, bigint, uuid, bytea)
  to service_role;

create or replace function public.release_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  released_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null then
    return false;
  end if;

  update gym_management_private.gym_member_sessions
  set refresh_lease_until = null,
      refresh_lease_id = null
  where session_digest = p_session_digest
    and token_version = p_expected_token_version
    and refresh_lease_id = p_lease_id
    and refresh_dispatch_lease_id is null
    and revoked_at is null
    and refresh_uncertain_at is null
    and not refresh_rotation_pending
    and refresh_lease_until > pg_catalog.clock_timestamp();

  get diagnostics released_rows = row_count;
  return released_rows = 1;
end;
$$;
revoke all on function public.release_gym_member_session_refresh(text, bigint, uuid)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.release_gym_member_session_refresh(text, bigint, uuid)
  to service_role;
-- END ORIGINAL FILE: 202612070005_gym_member_session_dispatch_start.sql

-- BEGIN ORIGINAL FILE: 202612070006_gym_member_session_expired_lease_reclaim.sql
-- Reclaim only expired refresh leases whose Auth request was never dispatched.
-- Prerequisites: migrations 202612070001 through 202612070005, in order.
-- Apply after 005. Dispatched leases remain permanently ineligible for reclaim.
-- This additive migration replaces only the claim function; it does not rewrite
-- or require rerunning migrations 001 through 005.

create or replace function public.claim_gym_member_session_refresh(
  p_session_digest text,
  p_expected_token_version bigint,
  p_lease_id uuid,
  p_lease_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  session_time timestamptz := pg_catalog.clock_timestamp();
  claimed_rows integer;
begin
  if p_session_digest is null or p_session_digest !~ '^[0-9a-f]{64}$'
     or p_expected_token_version is null or p_expected_token_version < 0
     or p_lease_id is null
     or p_lease_seconds is null or p_lease_seconds < 5 or p_lease_seconds > 30 then
    raise exception 'Invalid member session refresh lease' using errcode = '22023';
  end if;

  update gym_management_private.gym_member_sessions s
  set refresh_lease_until = session_time + (p_lease_seconds * interval '1 second'),
      refresh_lease_id = p_lease_id,
      refresh_dispatch_lease_id = null
  from public.gym_members m
  where s.session_digest = p_session_digest
    and s.token_version = p_expected_token_version
    and s.member_id = m.id
    and s.auth_user_id = m.auth_user_id
    and s.revoked_at is null
    and s.refresh_uncertain_at is null
    and not s.refresh_rotation_pending
    and (
      (s.refresh_lease_until is null and s.refresh_lease_id is null)
      or
      (s.refresh_lease_until <= session_time and s.refresh_lease_id is not null)
    )
    and s.refresh_dispatch_lease_id is null
    and s.expires_at > session_time
    and s.last_used_at > session_time - interval '24 hours'
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (session_time at time zone 'Asia/Kolkata')::date);

  get diagnostics claimed_rows = row_count;
  return claimed_rows = 1;
end;
$$;
revoke all on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.claim_gym_member_session_refresh(text, bigint, uuid, integer)
  to service_role;
-- END ORIGINAL FILE: 202612070006_gym_member_session_expired_lease_reclaim.sql
COMMIT;
