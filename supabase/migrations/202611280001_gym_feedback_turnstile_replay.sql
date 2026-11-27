-- Atomic one-time claims for verified Turnstile tokens.
-- Store only a server-generated HMAC digest; never pass or persist the raw Turnstile token here.
-- Prerequisite: 202611230001_gym_admin_scaling.sql created gym_management_private.

create table gym_management_private.gym_feedback_turnstile_replays (
  token_digest text not null check (token_digest ~ '^[0-9a-f]{64}$'),
  claimed_at timestamptz not null,
  expires_at timestamptz not null,
  constraint gym_feedback_turnstile_replays_pkey primary key (token_digest),
  constraint gym_feedback_turnstile_replays_expiry_check check (expires_at > claimed_at)
);

alter table gym_management_private.gym_feedback_turnstile_replays enable row level security;
revoke all on table gym_management_private.gym_feedback_turnstile_replays from public, anon, authenticated, service_role;

create index gym_feedback_turnstile_replays_expiry_idx
  on gym_management_private.gym_feedback_turnstile_replays (expires_at);

create function public.claim_gym_feedback_turnstile_token(p_token_digest text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  claim_time timestamptz := pg_catalog.clock_timestamp();
  inserted_rows integer;
begin
  if p_token_digest is null or p_token_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid Turnstile token digest' using errcode = '22023';
  end if;

  -- The primary key and ON CONFLICT make concurrent claims atomic: only one call can return true.
  insert into gym_management_private.gym_feedback_turnstile_replays
    (token_digest, claimed_at, expires_at)
  values (p_token_digest, claim_time, claim_time + interval '10 minutes')
  on conflict (token_digest) do nothing;
  get diagnostics inserted_rows = row_count;

  -- Opportunistically remove at most 1000 expired digests per claim; never touch feedback data.
  if pg_catalog.pg_try_advisory_xact_lock(
       pg_catalog.hashtextextended('gym-feedback-turnstile-replay-cleanup', 0)
     ) then
    delete from gym_management_private.gym_feedback_turnstile_replays
    where ctid in (
      select ctid
      from gym_management_private.gym_feedback_turnstile_replays
      where expires_at <= claim_time
      order by expires_at
      limit 1000
    );
  end if;

  return inserted_rows = 1;
end;
$$;

revoke all on function public.claim_gym_feedback_turnstile_token(text) from public, anon, authenticated;
grant execute on function public.claim_gym_feedback_turnstile_token(text) to service_role;
