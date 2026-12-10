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