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
