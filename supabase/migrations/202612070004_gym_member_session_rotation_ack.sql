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
