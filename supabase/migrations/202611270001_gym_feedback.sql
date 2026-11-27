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