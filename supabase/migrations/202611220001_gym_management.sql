-- Fitness Point Dude gym management tables.
-- No public access is granted. Gym staff are explicitly allow-listed in gym_admins.

create table if not exists public.gym_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.gym_members (
  id uuid primary key default gen_random_uuid(),
  member_code text not null unique,
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email text,
  joined_on date not null default current_date,
  membership_plan text not null check (char_length(trim(membership_plan)) between 2 and 80),
  membership_start date,
  membership_end date,
  status text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (membership_end is null or membership_start is null or membership_end >= membership_start)
);
create index if not exists gym_members_name_idx on public.gym_members (lower(full_name));
create index if not exists gym_members_status_idx on public.gym_members (status, created_at desc);

create table if not exists public.gym_attendance (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gym_members(id) on delete restrict,
  attendance_date date not null default current_date,
  checked_in_at timestamptz not null default now(),
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (member_id, attendance_date)
);
create index if not exists gym_attendance_date_idx on public.gym_attendance (attendance_date desc, checked_in_at desc);
create index if not exists gym_attendance_member_idx on public.gym_attendance (member_id, attendance_date desc);

create or replace function public.gym_validate_attendance_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.attendance_date > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Attendance cannot be recorded for a future date' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists gym_attendance_validate_date on public.gym_attendance;
create trigger gym_attendance_validate_date before insert or update on public.gym_attendance
for each row execute procedure public.gym_validate_attendance_date();

create table if not exists public.gym_fees (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gym_members(id) on delete restrict,
  description text not null check (char_length(trim(description)) between 2 and 120),
  amount numeric(10,2) not null check (amount > 0),
  due_date date not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists gym_fees_due_idx on public.gym_fees (due_date asc, created_at desc);
create index if not exists gym_fees_member_idx on public.gym_fees (member_id, due_date desc);

create table if not exists public.gym_payments (
  id uuid primary key default gen_random_uuid(),
  fee_id uuid not null references public.gym_fees(id) on delete restrict,
  amount numeric(10,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  paid_on date not null default ((now() at time zone 'Asia/Kolkata')::date),
  paid_at timestamptz not null default now(),
  reference text not null default '' check (char_length(reference) <= 120),
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists gym_payments_fee_idx on public.gym_payments (fee_id, paid_at desc);
create index if not exists gym_payments_paid_at_idx on public.gym_payments (paid_at desc);

create or replace function public.gym_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists gym_members_touch_updated_at on public.gym_members;
create trigger gym_members_touch_updated_at before update on public.gym_members
for each row execute procedure public.gym_touch_updated_at();

create or replace function public.is_gym_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.gym_admins a where a.user_id = (select auth.uid())
  )
$$;

alter table public.gym_admins enable row level security;
alter table public.gym_members enable row level security;
alter table public.gym_attendance enable row level security;
alter table public.gym_fees enable row level security;
alter table public.gym_payments enable row level security;

drop policy if exists "gym_admins_read_self" on public.gym_admins;
create policy "gym_admins_read_self" on public.gym_admins
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "gym_members_admin_all" on public.gym_members;
create policy "gym_members_admin_all" on public.gym_members
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());
drop policy if exists "gym_attendance_admin_all" on public.gym_attendance;
create policy "gym_attendance_admin_all" on public.gym_attendance
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());
drop policy if exists "gym_fees_admin_all" on public.gym_fees;
create policy "gym_fees_admin_all" on public.gym_fees
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());
drop policy if exists "gym_payments_admin_all" on public.gym_payments;
create policy "gym_payments_admin_all" on public.gym_payments
  for all to authenticated using (public.is_gym_admin()) with check (public.is_gym_admin());

revoke all on table public.gym_admins, public.gym_members, public.gym_attendance,
  public.gym_fees, public.gym_payments from anon, authenticated;
grant select on public.gym_admins to authenticated;
grant select, insert, update on public.gym_members to authenticated;
grant select, insert, delete on public.gym_attendance to authenticated;
grant select, insert on public.gym_fees to authenticated;
grant select on public.gym_payments to authenticated;

revoke all on function public.gym_touch_updated_at() from public, anon, authenticated;
revoke all on function public.gym_validate_attendance_date() from public, anon, authenticated;
revoke all on function public.is_gym_admin() from public, anon;
grant execute on function public.is_gym_admin() to authenticated;

create or replace view public.gym_fee_balances
with (security_invoker = true)
as
select
  f.id,
  f.member_id,
  f.description,
  f.amount,
  f.due_date,
  f.created_by,
  f.created_at,
  coalesce(sum(p.amount), 0)::numeric(10,2) as amount_paid,
  greatest(f.amount - coalesce(sum(p.amount), 0), 0)::numeric(10,2) as balance,
  case
    when coalesce(sum(p.amount), 0) >= f.amount then 'paid'
    when f.due_date < (now() at time zone 'Asia/Kolkata')::date then 'overdue'
    else 'pending'
  end as status
from public.gym_fees f
left join public.gym_payments p on p.fee_id = f.id
group by f.id;
revoke all on public.gym_fee_balances from anon, authenticated;
grant select on public.gym_fee_balances to authenticated;

create or replace function public.record_gym_payment(
  p_fee_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_reference text default '',
  p_paid_on date default ((now() at time zone 'Asia/Kolkata')::date)
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  fee_amount numeric(10,2);
  paid_amount numeric(10,2);
  effective_paid_on date;
  new_payment_id uuid;
begin
  if not public.is_gym_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'Payment amount must be greater than zero with at most two decimal places' using errcode = '22023';
  end if;
  if p_payment_method not in ('cash', 'upi', 'card', 'bank_transfer', 'other') then
    raise exception 'Invalid payment method' using errcode = '22023';
  end if;
  effective_paid_on := coalesce(p_paid_on, (now() at time zone 'Asia/Kolkata')::date);
  if effective_paid_on > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Payment date cannot be in the future' using errcode = '22023';
  end if;

  select f.amount into fee_amount from public.gym_fees f where f.id = p_fee_id for update;
  if fee_amount is null then
    raise exception 'Fee record not found' using errcode = 'P0002';
  end if;
  select coalesce(sum(p.amount), 0) into paid_amount from public.gym_payments p where p.fee_id = p_fee_id;
  if paid_amount + p_amount > fee_amount then
    raise exception 'Payment exceeds the outstanding balance' using errcode = '22023';
  end if;

  insert into public.gym_payments (fee_id, amount, payment_method, reference, paid_on, recorded_by)
  values (p_fee_id, p_amount, p_payment_method, coalesce(p_reference, ''), effective_paid_on, (select auth.uid()))
  returning id into new_payment_id;
  return new_payment_id;
end;
$$;
revoke all on function public.record_gym_payment(uuid, numeric, text, text, date) from public, anon;
grant execute on function public.record_gym_payment(uuid, numeric, text, text, date) to authenticated;
