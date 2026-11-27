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