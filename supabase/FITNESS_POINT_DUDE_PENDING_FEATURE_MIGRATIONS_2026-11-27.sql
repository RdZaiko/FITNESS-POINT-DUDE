-- Fitness Point Dude pending feature migrations (2026-11-27)
-- Prerequisites: the launch scaling and gym portal migrations are already applied.
-- Run this complete file once as postgres in Supabase SQL Editor; it is transaction-wrapped.
-- Do not rerun after a successful commit.
BEGIN;

-- BEGIN FEATURE MIGRATION: 202611270001_gym_feedback.sql
-- Public gym feedback with explicit consent and administrator moderation.
-- Prerequisite: the base gym migration providing public.is_gym_admin() must be applied.
-- Public submissions must use a server-side endpoint with validation and abuse controls.
-- service_role receives insert-only access to public fields; status remains pending by default.

create table public.gym_feedback (
  id uuid primary key default gen_random_uuid(),
  name text not null
    check (char_length(trim(name)) between 2 and 80),
  message text not null
    check (char_length(trim(message)) between 10 and 2000),
  rating smallint not null
    check (rating between 1 and 5),
  public_consent boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'hidden')),
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  moderated_by uuid references auth.users(id) on delete set null,
  moderated_at timestamptz,
  moderation_note text not null default ''
    check (char_length(moderation_note) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  constraint gym_feedback_moderation_timestamp_check
    check ((status = 'pending' and moderated_at is null)
      or (status <> 'pending' and moderated_at is not null)),
  constraint gym_feedback_pin_visibility_check
    check (not is_pinned or (status = 'approved' and public_consent))
);

create index gym_feedback_moderation_queue_idx
  on public.gym_feedback (created_at asc, id asc)
  where status = 'pending';

create index gym_feedback_public_order_idx
  on public.gym_feedback (is_pinned desc, created_at desc, id desc)
  where status = 'approved' and public_consent = true;

alter table public.gym_feedback enable row level security;

-- Default-deny table access. Public reads use a restricted view; submissions
-- use the server endpoint and the service_role's insert-only column grant.
revoke all on table public.gym_feedback from public, anon, authenticated, service_role;
grant select (id) on table public.gym_feedback to authenticated;
grant update (name, message, rating, public_consent, status, is_pinned,
  moderated_by, moderated_at, moderation_note, updated_by)
  on table public.gym_feedback to authenticated;
grant delete on table public.gym_feedback to authenticated;
grant insert (name, message, rating, public_consent)
  on table public.gym_feedback to service_role;

create policy gym_feedback_public_read_approved
  on public.gym_feedback
  for select to anon, authenticated
  using (status = 'approved' and public_consent = true);

create policy gym_feedback_admin_all
  on public.gym_feedback
  for all to authenticated
  using (public.is_gym_admin())
  with check (public.is_gym_admin());

-- The public view intentionally omits moderation notes, moderator IDs, and
-- other internal fields. The barrier prevents unsafe predicate pushdown.
create view public.gym_feedback_public
  with (security_barrier = true, security_invoker = false)
as
select id, name, message, rating, is_pinned, created_at
from public.gym_feedback
where status = 'approved' and public_consent = true;

revoke all on public.gym_feedback_public from public, anon, authenticated;
grant select on public.gym_feedback_public to anon, authenticated;

-- The administrator view runs with its owner’s table privileges, but returns
-- rows only when the existing security-definer admin check passes.
create view public.gym_feedback_admin
  with (security_barrier = true, security_invoker = false)
as
select id, name, message, rating, public_consent, status, is_pinned,
  created_at, updated_at, moderated_by, moderated_at, moderation_note, updated_by
from public.gym_feedback
where public.is_gym_admin();

revoke all on public.gym_feedback_admin from public, anon, authenticated;
grant select on public.gym_feedback_admin to authenticated;

create function public.gym_feedback_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;

revoke all on function public.gym_feedback_touch_updated_at() from public, anon, authenticated;
create trigger gym_feedback_touch_updated_at
  before update on public.gym_feedback
  for each row execute function public.gym_feedback_touch_updated_at();
-- END FEATURE MIGRATION: 202611270001_gym_feedback.sql

-- BEGIN FEATURE MIGRATION: 202611270002_gym_feedback_rate_limit.sql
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
-- END FEATURE MIGRATION: 202611270002_gym_feedback_rate_limit.sql

-- BEGIN FEATURE MIGRATION: 202611270003_gym_feedback_publication.sql
-- Add an explicit publication state so approval and public display are separate actions.
-- Prerequisite: 202611270001_gym_feedback.sql has created the feedback table and views.

alter table public.gym_feedback
  add column is_published boolean not null default false,
  add column published_at timestamptz,
  add column published_by uuid references auth.users(id) on delete set null,
  add constraint gym_feedback_publish_visibility_check
    check (not is_published or (status = 'approved' and public_consent and published_at is not null));

grant update (is_published, published_at, published_by)
  on table public.gym_feedback to authenticated;

-- Keep the public view shape unchanged; the new gate prevents approved-but-unpublished
-- entries from appearing until an administrator explicitly publishes them.
create or replace view public.gym_feedback_public
  with (security_barrier = true, security_invoker = false)
as
select id, name, message, rating, is_pinned, created_at
from public.gym_feedback
where status = 'approved' and public_consent = true and is_published = true;

revoke all on public.gym_feedback_public from public, anon, authenticated;
grant select on public.gym_feedback_public to anon, authenticated;

-- Add new moderation fields at the end to preserve all existing view column positions.
create or replace view public.gym_feedback_admin
  with (security_barrier = true, security_invoker = false)
as
select id, name, message, rating, public_consent, status, is_pinned,
  created_at, updated_at, moderated_by, moderated_at, moderation_note, updated_by,
  is_published, published_at, published_by
from public.gym_feedback
where public.is_gym_admin();

revoke all on public.gym_feedback_admin from public, anon, authenticated;
grant select on public.gym_feedback_admin to authenticated;
-- END FEATURE MIGRATION: 202611270003_gym_feedback_publication.sql

-- BEGIN FEATURE MIGRATION: 202611270004_gym_events_offers.sql
-- Public gym events and offers with administrator-only management.
-- Public reads are constrained by RLS to published entries within their India-local date range.

create table public.gym_events_offers (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 120),
  description text not null check (char_length(trim(description)) between 1 and 5000),
  image_url text not null default '' check (
    char_length(image_url) <= 1000
    and (image_url = '' or image_url ~ '^https://[^[:space:]]+$' or (image_url like '/%' and image_url not like '//%'))
  ),
  event_type text not null check (event_type in ('event', 'offer')),
  start_date date not null,
  end_date date not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'hidden', 'archived')),
  is_pinned boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  published_at timestamptz,
  published_by uuid references auth.users(id) on delete set null,
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  constraint gym_events_offers_dates_check check (end_date >= start_date),
  constraint gym_events_offers_publication_state_check check (
    (status = 'published' and published_at is not null and archived_at is null and archived_by is null)
    or (status <> 'published' and published_at is null and published_by is null)
  ),
  constraint gym_events_offers_archive_state_check check (
    (status = 'archived' and archived_at is not null)
    or (status <> 'archived' and archived_at is null and archived_by is null)
  ),
  constraint gym_events_offers_pin_state_check check (not is_pinned or status = 'published')
);

create index gym_events_offers_public_active_idx
  on public.gym_events_offers (start_date, end_date, is_pinned desc, created_at desc)
  where status = 'published';
create index gym_events_offers_admin_filter_idx
  on public.gym_events_offers (status, event_type, start_date, end_date, created_at desc, id desc);

alter table public.gym_events_offers enable row level security;
revoke all on table public.gym_events_offers from public, anon, authenticated, service_role;

-- Public and signed-in non-admin users receive only the fields exposed by the public view.
grant select (id, title, description, image_url, event_type, start_date, end_date, status, is_pinned, created_at)
  on table public.gym_events_offers to anon, authenticated;
-- Admins manage rows through the existing is_gym_admin() RLS policy.
grant select (id) on table public.gym_events_offers to authenticated;
grant insert (title, description, image_url, event_type, start_date, end_date, status, is_pinned,
  created_by, updated_by, published_at, published_by, archived_at, archived_by)
  on table public.gym_events_offers to authenticated;
grant update (title, description, image_url, event_type, start_date, end_date, status, is_pinned,
  updated_by, published_at, published_by, archived_at, archived_by)
  on table public.gym_events_offers to authenticated;
grant delete on table public.gym_events_offers to authenticated;

create policy gym_events_offers_public_read_active
  on public.gym_events_offers
  for select to anon, authenticated
  using (
    status = 'published'
    and (pg_catalog.now() at time zone 'Asia/Kolkata')::date between start_date and end_date
  );

create policy gym_events_offers_admin_all
  on public.gym_events_offers
  for all to authenticated
  using (public.is_gym_admin())
  with check (public.is_gym_admin());

-- Public view includes no admin metadata; security_invoker keeps the table's RLS in force.
create view public.gym_events_offers_public
  with (security_barrier = true, security_invoker = true)
as
select id, title, description, image_url, event_type, start_date, end_date, is_pinned, created_at
from public.gym_events_offers
where status = 'published'
  and (pg_catalog.now() at time zone 'Asia/Kolkata')::date between start_date and end_date;
revoke all on public.gym_events_offers_public from public, anon, authenticated;
grant select on public.gym_events_offers_public to anon, authenticated;

-- Authenticated administrators get a separate metadata-rich view guarded by is_gym_admin().
create view public.gym_events_offers_admin
  with (security_barrier = true, security_invoker = false)
as
select id, title, description, image_url, event_type, start_date, end_date, status, is_pinned,
  created_at, updated_at, created_by, updated_by, published_at, published_by, archived_at, archived_by
from public.gym_events_offers
where public.is_gym_admin();
revoke all on public.gym_events_offers_admin from public, anon, authenticated;
grant select on public.gym_events_offers_admin to authenticated;

create function public.gym_events_offers_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
revoke all on function public.gym_events_offers_touch_updated_at() from public, anon, authenticated;
create trigger gym_events_offers_touch_updated_at
  before update on public.gym_events_offers
  for each row execute function public.gym_events_offers_touch_updated_at();
-- END FEATURE MIGRATION: 202611270004_gym_events_offers.sql

-- BEGIN FEATURE MIGRATION: 202611270005_gym_feedback_published_select_policy.sql
-- Restrict direct base-table reads to feedback that is actually public.
-- The administrator policy remains unchanged and continues to use is_gym_admin().
alter policy gym_feedback_public_read_approved
  on public.gym_feedback
  using (status = 'approved' and public_consent = true and is_published = true);
-- END FEATURE MIGRATION: 202611270005_gym_feedback_published_select_policy.sql

COMMIT;
