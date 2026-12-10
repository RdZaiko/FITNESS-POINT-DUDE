-- Narrow server-only lookup needed to map a submitted phone number to the
-- UUID-based internal Supabase Auth email without granting table access.
-- Apply after 202611230001_gym_admin_scaling.sql and
-- 202611260001_gym_portal_and_audit.sql; the release sequence places it after
-- 202612070001_gym_member_sessions.sql.
create function public.resolve_active_gym_member_login(p_phone_e164 text)
returns table (member_id uuid, auth_user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.auth_user_id
  from public.gym_members m
  where p_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'
    and m.phone_e164 = p_phone_e164
    and m.auth_user_id is not null
    and m.status = 'active'
    and (m.membership_end is null
      or m.membership_end >= (pg_catalog.now() at time zone 'Asia/Kolkata')::date)
    and (
      select pg_catalog.count(*)
      from public.gym_members duplicate_check
      where duplicate_check.phone_e164 = p_phone_e164
    ) = 1;
$$;
revoke all on function public.resolve_active_gym_member_login(text)
  from PUBLIC, anon, authenticated, service_role;
grant execute on function public.resolve_active_gym_member_login(text)
  to service_role;
