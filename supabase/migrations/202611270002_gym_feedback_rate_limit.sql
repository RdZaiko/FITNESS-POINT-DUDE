-- Shared abuse throttling for anonymous feedback submissions.
-- Prerequisite: 202611230001_gym_admin_scaling.sql creates gym_management_private.
-- Apply this after 202611270001_gym_feedback.sql; the application never executes this file.

create table gym_management_private.gym_feedback_rate_limits (
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  request_count integer not null check (request_count > 0),
  primary key (fingerprint, window_start)
);

alter table gym_management_private.gym_feedback_rate_limits enable row level security;
revoke all on table gym_management_private.gym_feedback_rate_limits from public, anon, authenticated, service_role;
create index gym_feedback_rate_limits_window_idx
  on gym_management_private.gym_feedback_rate_limits (window_start);

create function public.consume_gym_feedback_submission_limit(p_fingerprint text)
returns table (allowed boolean, retry_after integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  bucket timestamptz := pg_catalog.date_bin(interval '10 minutes', pg_catalog.clock_timestamp(), timestamptz 'epoch');
  request_total integer;
begin
  if p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid feedback rate-limit fingerprint' using errcode = '22023';
  end if;

  insert into gym_management_private.gym_feedback_rate_limits as limits
    (fingerprint, window_start, request_count)
  values (p_fingerprint, bucket, 1)
  on conflict (fingerprint, window_start)
  do update set request_count = limits.request_count + 1
  returning request_count into request_total;

  -- Opportunistic bounded cleanup keeps expired hashed IP buckets from growing forever.
  if pg_catalog.pg_try_advisory_xact_lock(
       pg_catalog.hashtextextended('gym-feedback-rate-cleanup:' || bucket::text, 0)
     ) then
    delete from gym_management_private.gym_feedback_rate_limits
    where ctid in (
      select ctid from gym_management_private.gym_feedback_rate_limits
      where window_start < bucket - interval '7 days'
      order by window_start limit 1000
    );
  end if;

  return query select
    request_total <= 5,
    greatest(1, ceil(extract(epoch from ((bucket + interval '10 minutes') - pg_catalog.clock_timestamp())))::integer);
end;
$$;
revoke all on function public.consume_gym_feedback_submission_limit(text) from public, anon, authenticated;
grant execute on function public.consume_gym_feedback_submission_limit(text) to service_role;