-- Remove Events & Offers image access without deleting existing records or values.
-- The legacy image_url column remains stored but is no longer exposed to app roles.

revoke all on public.gym_events_offers_public from public, anon, authenticated, service_role;
revoke all on public.gym_events_offers_admin from public, anon, authenticated, service_role;
revoke select (image_url), insert (image_url), update (image_url)
  on table public.gym_events_offers from public, anon, authenticated, service_role;

create view public.gym_events_offers_public_text
  with (security_barrier = true, security_invoker = true)
as
select id, title, description, event_type, start_date, end_date, is_pinned, created_at
from public.gym_events_offers
where status = 'published'
  and (pg_catalog.now() at time zone 'Asia/Kolkata')::date between start_date and end_date;

revoke all on public.gym_events_offers_public_text from public, anon, authenticated, service_role;
grant select on public.gym_events_offers_public_text to anon, authenticated;

create view public.gym_events_offers_admin_text
  with (security_barrier = true, security_invoker = false)
as
select id, title, description, event_type, start_date, end_date, status, is_pinned,
  created_at, updated_at, created_by, updated_by, published_at, published_by, archived_at, archived_by
from public.gym_events_offers
where public.is_gym_admin();

revoke all on public.gym_events_offers_admin_text from public, anon, authenticated, service_role;
grant select on public.gym_events_offers_admin_text to authenticated;
