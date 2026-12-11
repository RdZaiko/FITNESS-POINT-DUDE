-- Member challenge join requests and administrator approval.
-- Requires 202611260001_gym_portal_and_audit.sql (gym_challenges,
-- gym_challenge_participants, current_gym_member_id(), is_active_gym_member(),
-- and is_gym_admin()). Apply after all existing gym portal migrations.

create table public.gym_challenge_join_requests (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.gym_challenges(id) on delete restrict,
  member_id uuid not null references public.gym_members(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default pg_catalog.now(),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  constraint gym_challenge_join_requests_review_state_check check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_by is not null and reviewed_at is not null)
  ),
  constraint gym_challenge_join_requests_challenge_member_key unique (challenge_id, member_id)
);

create index gym_challenge_join_requests_pending_idx
  on public.gym_challenge_join_requests (created_at, id)
  where status = 'pending';
create index gym_challenge_join_requests_member_idx
  on public.gym_challenge_join_requests (member_id, created_at desc);

alter table public.gym_challenge_join_requests enable row level security;
revoke all on table public.gym_challenge_join_requests from public, anon, authenticated, service_role;
grant select on table public.gym_challenge_join_requests to authenticated;

create policy gym_challenge_join_requests_admin_read
  on public.gym_challenge_join_requests
  for select to authenticated
  using (public.is_gym_admin());

create policy gym_challenge_join_requests_member_read_self
  on public.gym_challenge_join_requests
  for select to authenticated
  using (member_id = (select public.current_gym_member_id()));

create function public.request_gym_challenge_join(p_challenge_id uuid)
returns table (request_id uuid, request_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_member_id uuid;
  created_request_id uuid;
begin
  if (select auth.uid()) is null or not public.is_active_gym_member() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  target_member_id := public.current_gym_member_id();
  if target_member_id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform 1
  from public.gym_challenges c
  where c.id = p_challenge_id
    and c.status = 'published'
    and (pg_catalog.now() at time zone 'Asia/Kolkata')::date between c.starts_on and c.ends_on
  for share;
  if not found then
    raise exception 'Challenge is not open for requests' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.gym_challenge_participants cp
    where cp.challenge_id = p_challenge_id
      and cp.member_id = target_member_id
      and cp.status in ('joined', 'completed')
  ) then
    raise exception 'Member already participates in this challenge' using errcode = '23505';
  end if;

  insert into public.gym_challenge_join_requests (challenge_id, member_id)
  values (p_challenge_id, target_member_id)
  on conflict (challenge_id, member_id) do nothing
  returning id into created_request_id;

  if created_request_id is null then
    raise exception 'Challenge request already exists' using errcode = '23505';
  end if;

  return query select created_request_id, 'pending'::text;
end;
$$;
revoke all on function public.request_gym_challenge_join(uuid) from public, anon, service_role;
grant execute on function public.request_gym_challenge_join(uuid) to authenticated;

-- Keep the existing RPC name/signature, but change its outcome from immediate
-- participation to a persistent request so older callers cannot bypass review.
create or replace function public.join_gym_challenge(p_challenge_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_request_id uuid;
begin
  select requested.request_id into created_request_id
  from public.request_gym_challenge_join(p_challenge_id) as requested;
  return created_request_id;
end;
$$;
revoke all on function public.join_gym_challenge(uuid) from public, anon, service_role;
grant execute on function public.join_gym_challenge(uuid) to authenticated;

create function public.review_gym_challenge_join_request(p_request_id uuid, p_decision text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_request public.gym_challenge_join_requests%rowtype;
begin
  if (select auth.uid()) is null or not public.is_gym_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid review decision' using errcode = '22023';
  end if;

  select r.* into target_request
  from public.gym_challenge_join_requests r
  where r.id = p_request_id and r.status = 'pending'
  for update;
  if not found then
    raise exception 'Pending challenge request not found' using errcode = 'P0002';
  end if;

  if p_decision = 'approved' then
    perform 1
    from public.gym_challenges c
    where c.id = target_request.challenge_id
      and c.status = 'published'
      and (pg_catalog.now() at time zone 'Asia/Kolkata')::date between c.starts_on and c.ends_on
    for share;
    if not found then
      raise exception 'Challenge is no longer open' using errcode = '22023';
    end if;

    if exists (
      select 1 from public.gym_challenge_participants cp
      where cp.challenge_id = target_request.challenge_id
        and cp.member_id = target_request.member_id
        and cp.status in ('joined', 'completed')
    ) then
      raise exception 'Member already participates in this challenge' using errcode = '23505';
    end if;

    insert into public.gym_challenge_participants as existing_participation (challenge_id, member_id, status)
    values (target_request.challenge_id, target_request.member_id, 'joined')
    on conflict (challenge_id, member_id) do update
      set status = 'joined'
      where existing_participation.status = 'withdrawn';
  end if;

  update public.gym_challenge_join_requests r
  set status = p_decision, reviewed_by = (select auth.uid()), reviewed_at = pg_catalog.now()
  where r.id = target_request.id and r.status = 'pending';

  return p_decision;
end;
$$;
revoke all on function public.review_gym_challenge_join_request(uuid, text) from public, anon, service_role;
grant execute on function public.review_gym_challenge_join_request(uuid, text) to authenticated;
