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
