-- Additive gym portal and financial audit foundation.
-- No existing business rows are deleted or rewritten by this migration.

alter table public.gym_members
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null,
  add column if not exists birth_date date,
  add column if not exists profile_photo_path text;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.gym_members
    WHERE auth_user_id IS NOT NULL
    GROUP BY auth_user_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot create gym_members_auth_user_id_unique: duplicate non-null auth_user_id mappings exist. Resolve them before applying this migration.'
      USING ERRCODE = '23505';
  END IF;
END
$$;
create unique index if not exists gym_members_auth_user_id_unique
  on public.gym_members (auth_user_id) where auth_user_id is not null;

alter table public.gym_fees
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id),
  add column if not exists void_reason text;
alter table public.gym_payments
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id),
  add column if not exists void_reason text;

create table if not exists public.gym_financial_audit_log (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check (record_type in ('fee', 'payment')),
  record_id uuid not null,
  action text not null check (action in ('corrected', 'voided', 'restored')),
  performed_by uuid not null references auth.users(id),
  reason text not null check (char_length(trim(reason)) between 3 and 500),
  previous_values jsonb not null,
  new_values jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists gym_financial_audit_record_idx
  on public.gym_financial_audit_log (record_type, record_id, created_at desc);
alter table public.gym_financial_audit_log enable row level security;
revoke all on public.gym_financial_audit_log from public, anon, authenticated;
grant select on public.gym_financial_audit_log to authenticated;
create policy gym_financial_audit_admin_read on public.gym_financial_audit_log
  for select to authenticated using (public.is_gym_admin());

create or replace view public.gym_fee_balances
with (security_invoker = true)
as
select f.id, f.member_id, f.description, f.amount, f.due_date, f.created_by, f.created_at,
  coalesce(sum(p.amount) filter (where p.voided_at is null), 0)::numeric(10,2) as amount_paid,
  greatest(f.amount - coalesce(sum(p.amount) filter (where p.voided_at is null), 0), 0)::numeric(10,2) as balance,
  case when coalesce(sum(p.amount) filter (where p.voided_at is null), 0) >= f.amount then 'paid'
       when f.due_date < (now() at time zone 'Asia/Kolkata')::date then 'overdue'
       else 'pending' end as status
from public.gym_fees f
left join public.gym_payments p on p.fee_id = f.id
where f.voided_at is null
group by f.id;
revoke all on public.gym_fee_balances from public, anon, authenticated;
grant select on public.gym_fee_balances to authenticated;

create or replace function public.record_gym_payment(
  p_fee_id uuid, p_amount numeric, p_payment_method text,
  p_reference text default '', p_paid_on date default ((now() at time zone 'Asia/Kolkata')::date)
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare fee_amount numeric(10,2); paid_amount numeric(10,2); payment_date date; new_payment_id uuid;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 or p_amount <> round(p_amount, 2)
     or p_payment_method is null or p_payment_method not in ('cash','upi','card','bank_transfer','other')
     or char_length(coalesce(p_reference,'')) > 120 then
    raise exception 'Invalid payment details' using errcode = '22023';
  end if;
  payment_date := coalesce(p_paid_on, (now() at time zone 'Asia/Kolkata')::date);
  if payment_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Payment date cannot be in the future' using errcode = '22023';
  end if;
  select amount into fee_amount from public.gym_fees where id=p_fee_id and voided_at is null for update;
  if fee_amount is null then raise exception 'Fee record not found or voided' using errcode = 'P0002'; end if;
  select coalesce(sum(amount),0) into paid_amount from public.gym_payments where fee_id=p_fee_id and voided_at is null;
  if paid_amount+p_amount > fee_amount then raise exception 'Payment exceeds outstanding balance' using errcode = '22023'; end if;
  insert into public.gym_payments(fee_id,amount,payment_method,reference,paid_on,recorded_by)
  values(p_fee_id,p_amount,p_payment_method,coalesce(p_reference,''),payment_date,(select auth.uid())) returning id into new_payment_id;
  return new_payment_id;
end;
$$;
revoke all on function public.record_gym_payment(uuid,numeric,text,text,date) from public,anon;
grant execute on function public.record_gym_payment(uuid,numeric,text,text,date) to authenticated;

create or replace function public.is_active_gym_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gym_members m
    where m.auth_user_id = (select auth.uid()) and m.status = 'active'
      and (m.membership_end is null or m.membership_end >= (now() at time zone 'Asia/Kolkata')::date)
  )
$$;
revoke all on function public.is_active_gym_member() from public, anon;
grant execute on function public.is_active_gym_member() to authenticated;

create or replace function public.current_gym_member_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.gym_members m
  where m.auth_user_id=(select auth.uid()) and m.status='active'
    and (m.membership_end is null or m.membership_end >= (now() at time zone 'Asia/Kolkata')::date)
  limit 1
$$;
revoke all on function public.current_gym_member_id() from public,anon;
grant execute on function public.current_gym_member_id() to authenticated;

create or replace function public.gym_member_profile()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id',m.id,'member_code',m.member_code,'full_name',m.full_name,'phone_e164',m.phone_e164,
    'email',m.email,'birth_date',m.birth_date,'membership_plan',m.membership_plan,
    'membership_start',m.membership_start,'membership_end',m.membership_end,
    'status',m.status,'profile_photo_path',m.profile_photo_path
  )
  from public.gym_members m where m.id=public.current_gym_member_id()
$$;
revoke all on function public.gym_member_profile() from public,anon;
grant execute on function public.gym_member_profile() to authenticated;

drop policy if exists gym_member_read_own_profile on public.gym_members;
drop policy if exists gym_member_read_own_attendance on public.gym_attendance;
create policy gym_member_read_own_attendance on public.gym_attendance
  for select to authenticated using (member_id = (select public.current_gym_member_id()));
drop policy if exists gym_member_read_own_fees on public.gym_fees;
create policy gym_member_read_own_fees on public.gym_fees
  for select to authenticated using (member_id = (select public.current_gym_member_id()));
drop policy if exists gym_member_read_own_payments on public.gym_payments;
create policy gym_member_read_own_payments on public.gym_payments
  for select to authenticated using (exists (
    select 1 from public.gym_fees f where f.id = gym_payments.fee_id
      and f.member_id = (select public.current_gym_member_id())));

create table if not exists public.gym_workout_scores (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gym_members(id) on delete restrict,
  exercise text not null check (exercise in ('deadlift', 'bench_press', 'squat')),
  score_kg numeric(7,2) not null check (score_kg > 0 and score_kg <= 1000),
  recorded_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid not null references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text not null default '' check (char_length(review_note) <= 500),
  public_consent boolean not null default false,
  consented_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists gym_workout_scores_public_idx
  on public.gym_workout_scores (exercise, score_kg desc, recorded_on asc)
  where status = 'approved' and public_consent = true;
alter table public.gym_workout_scores enable row level security;
revoke all on public.gym_workout_scores from public, anon, authenticated;
grant select, insert, update on public.gym_workout_scores to authenticated;
create policy gym_scores_admin_all on public.gym_workout_scores
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());
create policy gym_scores_member_read_own on public.gym_workout_scores
  for select to authenticated using (member_id = (select public.current_gym_member_id()));
create policy gym_scores_member_submit_pending on public.gym_workout_scores
  for insert to authenticated with check (
    submitted_by = (select auth.uid()) and status = 'pending' and public_consent = false
    and reviewed_by is null and reviewed_at is null
    and member_id = (select public.current_gym_member_id()));

create or replace function public.gym_public_strength_leaderboard()
returns table (rank bigint, member_name text, exercise text, score_kg numeric, recorded_on date)
language sql stable security definer set search_path = '' as $$
  with personal_best as (
    select distinct on (s.member_id,s.exercise) s.member_id,s.exercise,s.score_kg,s.recorded_on,s.id
    from public.gym_workout_scores s join public.gym_members m on m.id=s.member_id
    where s.status='approved' and s.public_consent=true and s.consented_at is not null and m.status='active'
    order by s.member_id,s.exercise,s.score_kg desc,s.recorded_on asc,s.id asc
  ), ranked as (
    select row_number() over(partition by pb.exercise order by pb.score_kg desc,pb.recorded_on asc,pb.id asc) as position,
      pb.member_id,m.full_name,pb.exercise,pb.score_kg,pb.recorded_on
    from personal_best pb join public.gym_members m on m.id=pb.member_id
  )
  select ranked.position,ranked.full_name,ranked.exercise,ranked.score_kg,ranked.recorded_on
  from ranked where ranked.position<=10
$$;
revoke all on function public.gym_public_strength_leaderboard() from public;
grant execute on function public.gym_public_strength_leaderboard() to anon,authenticated;

create or replace function public.gym_public_strength_overall()
returns table (rank bigint, member_name text, deadlift_kg numeric, bench_press_kg numeric, squat_kg numeric, total_kg numeric)
language sql stable security definer set search_path = '' as $$
  with personal_best as (
    select distinct on (s.member_id,s.exercise) s.member_id,s.exercise,s.score_kg,s.recorded_on,s.id
    from public.gym_workout_scores s join public.gym_members m on m.id=s.member_id
    where s.status='approved' and s.public_consent=true and s.consented_at is not null and m.status='active'
    order by s.member_id,s.exercise,s.score_kg desc,s.recorded_on asc,s.id asc
  ), totals as (
    select pb.member_id,m.full_name,
      max(pb.score_kg) filter(where pb.exercise='deadlift') as deadlift_kg,
      max(pb.score_kg) filter(where pb.exercise='bench_press') as bench_press_kg,
      max(pb.score_kg) filter(where pb.exercise='squat') as squat_kg
    from personal_best pb join public.gym_members m on m.id=pb.member_id
    group by pb.member_id,m.full_name
    having count(distinct pb.exercise)=3
  )
  select row_number() over(order by (deadlift_kg+bench_press_kg+squat_kg) desc,member_id),full_name,
    deadlift_kg,bench_press_kg,squat_kg,(deadlift_kg+bench_press_kg+squat_kg)::numeric
  from totals order by (deadlift_kg+bench_press_kg+squat_kg) desc,member_id limit 3
$$;
revoke all on function public.gym_public_strength_overall() from public;
grant execute on function public.gym_public_strength_overall() to anon,authenticated;

create table if not exists public.gym_challenges (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 4000),
  starts_on date not null,
  ends_on date not null,
  rules text not null default '' check (char_length(rules) <= 4000),
  rewards text not null default '' check (char_length(rewards) <= 1000),
  status text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create table if not exists public.gym_challenge_participants (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.gym_challenges(id) on delete restrict,
  member_id uuid not null references public.gym_members(id) on delete restrict,
  joined_at timestamptz not null default now(),
  progress text not null default '' check (char_length(progress) <= 1000),
  status text not null default 'joined' check (status in ('joined', 'completed', 'withdrawn')),
  unique (challenge_id, member_id)
);
create index if not exists gym_challenges_status_dates_idx on public.gym_challenges (status, starts_on, ends_on);
create index if not exists gym_challenge_participants_member_idx on public.gym_challenge_participants (member_id, joined_at desc);
alter table public.gym_challenges enable row level security;
alter table public.gym_challenge_participants enable row level security;
revoke all on public.gym_challenges, public.gym_challenge_participants from public, anon, authenticated;
grant select on public.gym_challenges to anon, authenticated;
grant insert, update, delete on public.gym_challenges to authenticated;
grant select, insert, update, delete on public.gym_challenge_participants to authenticated;
create policy gym_challenges_admin_all on public.gym_challenges
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());
create policy gym_challenges_public_read on public.gym_challenges
  for select to anon, authenticated using (status = 'published');
create policy gym_challenge_participants_admin_all on public.gym_challenge_participants
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());
create policy gym_challenge_participants_member_read_self on public.gym_challenge_participants
  for select to authenticated using (member_id = (select public.current_gym_member_id()));

create or replace function public.set_gym_score_public_consent(p_score_id uuid,p_consent boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_active_gym_member() then raise exception 'Not authorized' using errcode='42501'; end if;
  update public.gym_workout_scores s set public_consent=p_consent,
    consented_at=case when p_consent then now() else null end
  from public.gym_members m
  where s.id=p_score_id and s.member_id=m.id and m.auth_user_id=auth.uid() and s.status='approved';
  if not found then raise exception 'Approved score not found' using errcode='P0002'; end if;
end;
$$;
revoke all on function public.set_gym_score_public_consent(uuid,boolean) from public,anon;
grant execute on function public.set_gym_score_public_consent(uuid,boolean) to authenticated;

create or replace function public.join_gym_challenge(p_challenge_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare target_member uuid; participant_id uuid;
begin
  if auth.uid() is null or not public.is_active_gym_member() then raise exception 'Not authorized' using errcode = '42501'; end if;
  select id into target_member from public.gym_members where auth_user_id = auth.uid() and status = 'active';
  insert into public.gym_challenge_participants(challenge_id, member_id)
  select c.id, target_member from public.gym_challenges c
  where c.id = p_challenge_id and c.status = 'published'
    and (now() at time zone 'Asia/Kolkata')::date between c.starts_on and c.ends_on
  on conflict (challenge_id, member_id) do update set status = 'joined'
  returning id into participant_id;
  if participant_id is null then raise exception 'Challenge is not open for joining' using errcode = '22023'; end if;
  return participant_id;
end;
$$;
revoke all on function public.join_gym_challenge(uuid) from public, anon;
grant execute on function public.join_gym_challenge(uuid) to authenticated;

create or replace function public.update_gym_challenge_progress(p_participant_id uuid,p_progress text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_active_gym_member() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_progress is null or char_length(p_progress)>1000 then raise exception 'Progress note is too long' using errcode='22023'; end if;
  update public.gym_challenge_participants cp set progress=trim(p_progress)
  from public.gym_members m,public.gym_challenges c
  where cp.id=p_participant_id and cp.member_id=m.id and m.auth_user_id=auth.uid()
    and cp.challenge_id=c.id and cp.status='joined' and c.status='published'
    and (now() at time zone 'Asia/Kolkata')::date between c.starts_on and c.ends_on;
  if not found then raise exception 'Active challenge participation not found' using errcode='P0002'; end if;
end;
$$;
revoke all on function public.update_gym_challenge_progress(uuid,text) from public,anon;
grant execute on function public.update_gym_challenge_progress(uuid,text) to authenticated;

create table if not exists public.gym_attendance_verification_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gym_members(id) on delete restrict,
  attendance_date date not null default ((now() at time zone 'Asia/Kolkata')::date),
  location_accuracy_m numeric(7,2),
  camera_permission_granted boolean not null default false,
  status text not null default 'pending_review' check (status in ('pending_review', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text not null default '' check (char_length(review_note) <= 500),
  created_at timestamptz not null default now(),
  unique (member_id, attendance_date),
  check (location_accuracy_m is null or location_accuracy_m between 0 and 10000)
);
alter table public.gym_attendance add column if not exists verification_status text not null default 'manual'
  check (verification_status in ('manual', 'staff_verified', 'pending_review'));
alter table public.gym_attendance add column if not exists verification_request_id uuid
  references public.gym_attendance_verification_requests(id) on delete restrict;
alter table public.gym_attendance_verification_requests enable row level security;
revoke all on public.gym_attendance_verification_requests from public, anon, authenticated;
grant select, insert, update on public.gym_attendance_verification_requests to authenticated;
create policy gym_attendance_requests_admin_all on public.gym_attendance_verification_requests
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());
create policy gym_attendance_requests_member_read_own on public.gym_attendance_verification_requests
  for select to authenticated using (member_id = (select public.current_gym_member_id()));
create policy gym_attendance_requests_member_submit_own on public.gym_attendance_verification_requests
  for insert to authenticated with check (
    status = 'pending_review' and reviewed_by is null and reviewed_at is null
    and attendance_date = (now() at time zone 'Asia/Kolkata')::date
    and member_id = (select public.current_gym_member_id()));

create or replace function public.review_gym_attendance_request(p_request_id uuid,p_decision text,p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare request_row public.gym_attendance_verification_requests%rowtype;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_decision is null or p_decision not in ('approved','rejected') or char_length(coalesce(p_note,''))>500 then
    raise exception 'Invalid attendance review' using errcode='22023';
  end if;
  select * into request_row from public.gym_attendance_verification_requests
    where id=p_request_id and status='pending_review' for update;
  if not found then raise exception 'Pending request not found' using errcode='P0002'; end if;
  if p_decision='approved' then
    insert into public.gym_attendance(member_id,attendance_date,recorded_by,verification_status,verification_request_id)
    values(request_row.member_id,request_row.attendance_date,(select auth.uid()),'staff_verified',request_row.id)
    on conflict(member_id,attendance_date) do nothing;
    if not found then raise exception 'Attendance already exists for this member and date' using errcode='23505'; end if;
  end if;
  update public.gym_attendance_verification_requests
  set status=p_decision,reviewed_by=(select auth.uid()),reviewed_at=now(),review_note=coalesce(p_note,'')
  where id=p_request_id;
end;
$$;
revoke all on function public.review_gym_attendance_request(uuid,text,text) from public,anon;
grant execute on function public.review_gym_attendance_request(uuid,text,text) to authenticated;

create or replace function public.gym_admin_dashboard_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare today_india date := (now() at time zone 'Asia/Kolkata')::date; result jsonb;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  select jsonb_build_object(
    'members',(select count(*) from public.gym_members),
    'activeMembers',(select count(*) from public.gym_members where status='active' and (membership_end is null or membership_end>=today_india)),
    'archivedMembers',(select count(*) from public.gym_members where status='archived'),
    'pastMembers',(select count(*) from public.gym_members where status<>'active' or (membership_end is not null and membership_end<today_india)),
    'attendanceToday',(select count(*) from public.gym_attendance where attendance_date=today_india),
    'pendingFees',count(*) filter(where b.status='pending'),
    'overdueFees',count(*) filter(where b.status='overdue'),
    'outstanding',coalesce(sum(b.balance),0),
    'paidFees',count(*) filter(where b.status='paid'),
    'collectedToday',(select coalesce(sum(amount),0) from public.gym_payments where paid_on=today_india and voided_at is null),
    'today',today_india
  ) into result from public.gym_fee_balances b;
  return result;
end;
$$;
revoke all on function public.gym_admin_dashboard_stats() from public,anon;
grant execute on function public.gym_admin_dashboard_stats() to authenticated;

create or replace function public.correct_gym_fee(p_fee_id uuid,p_description text,p_amount numeric,p_due_date date,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare old_row public.gym_fees%rowtype; paid_total numeric(10,2);
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_description is null or char_length(trim(p_description)) not between 2 and 120
     or p_amount is null or p_amount<=0 or p_amount>10000000 or p_amount<>round(p_amount,2)
     or p_due_date is null or p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then
    raise exception 'Invalid fee correction' using errcode='22023';
  end if;
  select * into old_row from public.gym_fees where id=p_fee_id and voided_at is null for update;
  if not found then raise exception 'Fee record not found or voided' using errcode='P0002'; end if;
  select coalesce(sum(amount),0) into paid_total from public.gym_payments where fee_id=p_fee_id and voided_at is null;
  if p_amount<paid_total then raise exception 'Fee amount cannot be lower than active payments' using errcode='22023'; end if;
  update public.gym_fees set description=trim(p_description),amount=p_amount,due_date=p_due_date where id=p_fee_id;
  insert into public.gym_financial_audit_log(record_type,record_id,action,performed_by,reason,previous_values,new_values)
  values('fee',p_fee_id,'corrected',(select auth.uid()),trim(p_reason),
    jsonb_build_object('description',old_row.description,'amount',old_row.amount,'due_date',old_row.due_date),
    jsonb_build_object('description',trim(p_description),'amount',p_amount,'due_date',p_due_date));
end;
$$;
revoke all on function public.correct_gym_fee(uuid,text,numeric,date,text) from public,anon;
grant execute on function public.correct_gym_fee(uuid,text,numeric,date,text) to authenticated;

create or replace function public.correct_gym_payment(
  p_payment_id uuid,p_amount numeric,p_payment_method text,p_reference text,p_paid_on date,p_reason text
)
returns void language plpgsql security definer set search_path = '' as $$
declare target_fee uuid; fee_amount numeric(10,2); paid_total numeric(10,2); old_row public.gym_payments%rowtype;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_amount is null or p_amount<=0 or p_amount>10000000 or p_amount<>round(p_amount,2)
     or p_payment_method is null or p_payment_method not in ('cash','upi','card','bank_transfer','other')
     or char_length(coalesce(p_reference,''))>120 or p_paid_on is null
     or p_paid_on>(now() at time zone 'Asia/Kolkata')::date
     or p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then
    raise exception 'Invalid payment correction; payment date cannot be in the future' using errcode='22023';
  end if;
  select fee_id into target_fee from public.gym_payments where id=p_payment_id and voided_at is null;
  if target_fee is null then raise exception 'Payment record not found or voided' using errcode='P0002'; end if;
  select amount into fee_amount from public.gym_fees where id=target_fee and voided_at is null for update;
  if fee_amount is null then raise exception 'Fee record not found or voided' using errcode='P0002'; end if;
  select * into old_row from public.gym_payments where id=p_payment_id and voided_at is null for update;
  if not found then raise exception 'Payment record not found or voided' using errcode='P0002'; end if;
  select coalesce(sum(amount),0) into paid_total from public.gym_payments where fee_id=target_fee and voided_at is null and id<>p_payment_id;
  if paid_total+p_amount>fee_amount then raise exception 'Payment exceeds outstanding balance' using errcode='22023'; end if;
  update public.gym_payments set amount=p_amount,payment_method=p_payment_method,reference=coalesce(p_reference,''),paid_on=p_paid_on where id=p_payment_id;
  insert into public.gym_financial_audit_log(record_type,record_id,action,performed_by,reason,previous_values,new_values)
  values('payment',p_payment_id,'corrected',(select auth.uid()),trim(p_reason),
    jsonb_build_object('amount',old_row.amount,'payment_method',old_row.payment_method,'reference',old_row.reference,'paid_on',old_row.paid_on),
    jsonb_build_object('amount',p_amount,'payment_method',p_payment_method,'reference',coalesce(p_reference,''),'paid_on',p_paid_on));
end;
$$;
revoke all on function public.correct_gym_payment(uuid,numeric,text,text,date,text) from public,anon;
grant execute on function public.correct_gym_payment(uuid,numeric,text,text,date,text) to authenticated;

create or replace function public.void_gym_payment(p_payment_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare target_fee uuid; old_row public.gym_payments%rowtype;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then raise exception 'A correction reason is required' using errcode='22023'; end if;
  select fee_id into target_fee from public.gym_payments where id=p_payment_id and voided_at is null;
  if target_fee is null then raise exception 'Payment record not found or voided' using errcode='P0002'; end if;
  perform 1 from public.gym_fees where id=target_fee for update;
  select * into old_row from public.gym_payments where id=p_payment_id and voided_at is null for update;
  if not found then raise exception 'Payment record not found or voided' using errcode='P0002'; end if;
  update public.gym_payments set voided_at=now(),voided_by=(select auth.uid()),void_reason=trim(p_reason) where id=p_payment_id;
  insert into public.gym_financial_audit_log(record_type,record_id,action,performed_by,reason,previous_values,new_values)
  values('payment',p_payment_id,'voided',(select auth.uid()),trim(p_reason),
    jsonb_build_object('amount',old_row.amount,'payment_method',old_row.payment_method,'reference',old_row.reference,'paid_on',old_row.paid_on),
    jsonb_build_object('voided_at',now(),'voided_by',(select auth.uid()),'void_reason',trim(p_reason)));
end;
$$;
revoke all on function public.void_gym_payment(uuid,text) from public,anon;
grant execute on function public.void_gym_payment(uuid,text) to authenticated;

create or replace function public.void_gym_fee(p_fee_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare old_row public.gym_fees%rowtype;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then raise exception 'A correction reason is required' using errcode='22023'; end if;
  select * into old_row from public.gym_fees where id=p_fee_id and voided_at is null for update;
  if not found then raise exception 'Fee record not found or already voided' using errcode='P0002'; end if;
  if exists(select 1 from public.gym_payments where fee_id=p_fee_id and voided_at is null) then
    raise exception 'Void active payments before voiding this fee' using errcode='22023';
  end if;
  update public.gym_fees set voided_at=now(),voided_by=(select auth.uid()),void_reason=trim(p_reason) where id=p_fee_id;
  insert into public.gym_financial_audit_log(record_type,record_id,action,performed_by,reason,previous_values,new_values)
  values('fee',p_fee_id,'voided',(select auth.uid()),trim(p_reason),
    jsonb_build_object('description',old_row.description,'amount',old_row.amount,'due_date',old_row.due_date),
    jsonb_build_object('voided_at',now(),'voided_by',(select auth.uid()),'void_reason',trim(p_reason)));
end;
$$;
revoke all on function public.void_gym_fee(uuid,text) from public,anon;
grant execute on function public.void_gym_fee(uuid,text) to authenticated;

create or replace function public.restore_gym_fee(p_fee_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare old_row public.gym_fees%rowtype;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then raise exception 'A restore reason is required' using errcode='22023'; end if;
  select * into old_row from public.gym_fees where id=p_fee_id and voided_at is not null for update;
  if not found then raise exception 'Voided fee record not found' using errcode='P0002'; end if;
  update public.gym_fees set voided_at=null,voided_by=null,void_reason=null where id=p_fee_id;
  insert into public.gym_financial_audit_log(record_type,record_id,action,performed_by,reason,previous_values,new_values)
  values('fee',p_fee_id,'restored',(select auth.uid()),trim(p_reason),
    jsonb_build_object('voided_at',old_row.voided_at,'voided_by',old_row.voided_by,'void_reason',old_row.void_reason),
    jsonb_build_object('voided_at',null,'voided_by',null,'void_reason',null));
end;
$$;
revoke all on function public.restore_gym_fee(uuid,text) from public,anon;
grant execute on function public.restore_gym_fee(uuid,text) to authenticated;

create or replace function public.restore_gym_payment(p_payment_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare target_fee uuid; fee_amount numeric(10,2); paid_total numeric(10,2); old_row public.gym_payments%rowtype;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode='42501'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then raise exception 'A restore reason is required' using errcode='22023'; end if;
  select fee_id into target_fee from public.gym_payments where id=p_payment_id and voided_at is not null;
  if target_fee is null then raise exception 'Voided payment record not found' using errcode='P0002'; end if;
  select amount into fee_amount from public.gym_fees where id=target_fee and voided_at is null for update;
  if fee_amount is null then raise exception 'Restore the associated fee first' using errcode='22023'; end if;
  select * into old_row from public.gym_payments where id=p_payment_id and voided_at is not null for update;
  if not found then raise exception 'Voided payment record not found' using errcode='P0002'; end if;
  select coalesce(sum(amount),0) into paid_total from public.gym_payments where fee_id=target_fee and voided_at is null;
  if paid_total+old_row.amount>fee_amount then raise exception 'Restoring this payment would exceed the fee balance' using errcode='22023'; end if;
  update public.gym_payments set voided_at=null,voided_by=null,void_reason=null where id=p_payment_id;
  insert into public.gym_financial_audit_log(record_type,record_id,action,performed_by,reason,previous_values,new_values)
  values('payment',p_payment_id,'restored',(select auth.uid()),trim(p_reason),
    jsonb_build_object('voided_at',old_row.voided_at,'voided_by',old_row.voided_by,'void_reason',old_row.void_reason),
    jsonb_build_object('voided_at',null,'voided_by',null,'void_reason',null));
end;
$$;
revoke all on function public.restore_gym_payment(uuid,text) from public,anon;
grant execute on function public.restore_gym_payment(uuid,text) to authenticated;
