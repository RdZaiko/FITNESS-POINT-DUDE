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