-- Shared API throttling, stable admin pagination, and exact dashboard aggregates.
-- Review and apply manually in the intended Supabase project; never run from the app.

-- Use a new, unexposed schema. If the name is already taken, stop for review
-- instead of changing access to a pre-existing schema.
create schema gym_management_private;

create table if not exists gym_management_private.gym_api_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  operation text not null check (operation in ('read', 'write')),
  window_start timestamptz not null,
  request_count integer not null check (request_count > 0),
  primary key (user_id, operation, window_start)
);
alter table gym_management_private.gym_api_rate_limits enable row level security;
revoke all on table gym_management_private.gym_api_rate_limits from public, anon, authenticated;
create index if not exists gym_api_rate_limits_window_idx
  on gym_management_private.gym_api_rate_limits (window_start);
create index if not exists gym_members_active_name_cursor_idx
  on public.gym_members (full_name, id) where status = 'active';
create index if not exists gym_fees_due_cursor_idx
  on public.gym_fees (due_date, id);

create or replace function public.consume_gym_api_limit(p_operation text)
returns table (allowed boolean, retry_after integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  bucket timestamptz := date_trunc('minute', clock_timestamp());
  request_total integer;
  request_limit integer;
begin
  if actor is null or not public.is_gym_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_operation is null or p_operation not in ('read', 'write') then
    raise exception 'Invalid operation' using errcode = '22023';
  end if;
  request_limit := case when p_operation = 'write' then 30 else 120 end;

  insert into gym_management_private.gym_api_rate_limits as limits
    (user_id, operation, window_start, request_count)
  values (actor, p_operation, bucket, 1)
  on conflict (user_id, operation, window_start)
  do update set request_count = limits.request_count + 1
  returning request_count into request_total;

  -- One caller per minute deletes at most 1,000 expired buckets.
  if pg_catalog.pg_try_advisory_xact_lock(
       pg_catalog.hashtextextended('gym-api-rate-cleanup:' || bucket::text, 0)
     ) then
    delete from gym_management_private.gym_api_rate_limits
    where ctid in (
      select ctid from gym_management_private.gym_api_rate_limits
      where window_start < bucket - interval '2 days'
      order by window_start limit 1000
    );
  end if;

  return query select
    request_total <= request_limit,
    greatest(1, ceil(extract(epoch from ((bucket + interval '1 minute') - clock_timestamp())))::integer);
end;
$$;
revoke all on function public.consume_gym_api_limit(text) from public, anon;
grant execute on function public.consume_gym_api_limit(text) to authenticated;

create or replace function public.gym_admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today_india date := (now() at time zone 'Asia/Kolkata')::date;
  result jsonb;
begin
  if not public.is_gym_admin() then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'members', (select count(*) from public.gym_members),
    'activeMembers', (select count(*) from public.gym_members where status = 'active'),
    'archivedMembers', (select count(*) from public.gym_members where status = 'archived'),
    'attendanceToday', (select count(*) from public.gym_attendance where attendance_date = today_india),
    'pendingFees', count(*) filter (where b.status = 'pending'),
    'overdueFees', count(*) filter (where b.status = 'overdue'),
    'outstanding', coalesce(sum(b.balance), 0),
    'paidFees', count(*) filter (where b.status = 'paid'),
    'collectedToday', (select coalesce(sum(amount), 0) from public.gym_payments where paid_on = today_india),
    'today', today_india
  ) into result from public.gym_fee_balances b;
  return result;
end;
$$;
revoke all on function public.gym_admin_dashboard_stats() from public, anon;
grant execute on function public.gym_admin_dashboard_stats() to authenticated;

create or replace function public.gym_admin_fee_page(
  p_search text default '', p_status text default 'all', p_limit integer default 50,
  p_after_created_at timestamptz default null, p_after_id uuid default null,
  p_created_from date default null, p_created_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  total_rows bigint;
  page_items jsonb;
  summary jsonb;
  last_created_at timestamptz;
  last_id uuid;
  has_more boolean;
  search_text text := lower(trim(coalesce(p_search, '')));
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_search is null or char_length(p_search) > 120 or p_limit is null or p_limit < 1 or p_limit > 100
     or p_status is null or p_status not in ('all', 'pending', 'overdue', 'paid')
     or ((p_after_created_at is null) <> (p_after_id is null))
     or (p_created_from is not null and p_created_to is not null and p_created_from > p_created_to) then
    raise exception 'Invalid page request' using errcode = '22023';
  end if;

  select count(*) into total_rows
  from public.gym_fee_balances b left join public.gym_members m on m.id = b.member_id
  where (p_status = 'all' or b.status = p_status)
    and (p_created_from is null or b.created_at at time zone 'Asia/Kolkata' >= p_created_from::timestamp)
    and (p_created_to is null or b.created_at at time zone 'Asia/Kolkata' < (p_created_to + 1)::timestamp)
    and (search_text = '' or strpos(lower(concat_ws(' ', m.full_name, m.member_code, b.description)), search_text) > 0);
  select jsonb_build_object(
    'pendingFees', count(*) filter (where b.status = 'pending'),
    'overdueFees', count(*) filter (where b.status = 'overdue'),
    'paidFees', count(*) filter (where b.status = 'paid'),
    'outstanding', coalesce(sum(b.balance), 0)
  ) into summary from public.gym_fee_balances b
  where (p_created_from is null or b.created_at at time zone 'Asia/Kolkata' >= p_created_from::timestamp)
    and (p_created_to is null or b.created_at at time zone 'Asia/Kolkata' < (p_created_to + 1)::timestamp);

  select coalesce(jsonb_agg(p.payload order by p.created_at asc, p.id asc) filter (where p.row_no <= p_limit), '[]'::jsonb),
         (array_agg(p.created_at order by p.created_at asc, p.id asc) filter (where p.row_no <= p_limit))[p_limit],
         (array_agg(p.id order by p.created_at asc, p.id asc) filter (where p.row_no <= p_limit))[p_limit],
         count(*) > p_limit
  into page_items, last_created_at, last_id, has_more
  from (
    select b.id, b.due_date, b.created_at,
      row_number() over (order by b.created_at asc, b.id asc) as row_no,
      jsonb_build_object('id', b.id, 'member_id', b.member_id, 'description', b.description,
        'amount', b.amount, 'due_date', b.due_date, 'amount_paid', b.amount_paid,
        'balance', b.balance, 'status', b.status, 'created_at', b.created_at,
        'member', case when m.id is null then null else jsonb_build_object(
          'id', m.id, 'member_code', m.member_code, 'full_name', m.full_name,
          'phone_e164', m.phone_e164, 'status', m.status) end) as payload
    from public.gym_fee_balances b left join public.gym_members m on m.id = b.member_id
    where (p_status = 'all' or b.status = p_status)
      and (p_created_from is null or b.created_at at time zone 'Asia/Kolkata' >= p_created_from::timestamp)
      and (p_created_to is null or b.created_at at time zone 'Asia/Kolkata' < (p_created_to + 1)::timestamp)
      and (search_text = '' or strpos(lower(concat_ws(' ', m.full_name, m.member_code, b.description)), search_text) > 0)
      and (p_after_created_at is null or (b.created_at, b.id) > (p_after_created_at, p_after_id))
    order by b.created_at asc, b.id asc limit p_limit + 1
  ) p;
  return jsonb_build_object('items', page_items, 'total', total_rows, 'summary', summary,
    'hasMore', coalesce(has_more, false),
    'nextCursor', case when coalesce(has_more, false) then jsonb_build_object('createdAt', last_created_at, 'id', last_id) else null end);
end;
$$;
revoke all on function public.gym_admin_fee_page(text, text, integer, timestamptz, uuid, date, date) from public, anon;
grant execute on function public.gym_admin_fee_page(text, text, integer, timestamptz, uuid, date, date) to authenticated;

create or replace function public.gym_admin_payment_page(
  p_search text default '', p_from date default null, p_to date default null,
  p_limit integer default 50, p_after_paid_at timestamptz default null,
  p_after_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  total_rows bigint;
  total_amount numeric;
  page_items jsonb;
  last_paid_at timestamptz;
  last_id uuid;
  has_more boolean;
  search_text text := lower(trim(coalesce(p_search, '')));
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_search is null or char_length(p_search) > 120 or p_limit is null or p_limit < 1 or p_limit > 100
    or (p_from is not null and p_to is not null and p_from > p_to)
    or ((p_after_paid_at is null) <> (p_after_id is null)) then
    raise exception 'Invalid page request' using errcode = '22023';
  end if;

  select count(*), coalesce(sum(p.amount) filter (where p.voided_at is null), 0) into total_rows, total_amount
  from public.gym_payments p join public.gym_fees f on f.id = p.fee_id
  left join public.gym_members m on m.id = f.member_id
  where (p_from is null or p.paid_on >= p_from) and (p_to is null or p.paid_on <= p_to)
    and (search_text = '' or strpos(lower(concat_ws(' ', m.full_name, m.member_code, f.description, p.reference, p.payment_method)), search_text) > 0);

  select coalesce(jsonb_agg(p.payload order by p.paid_at desc, p.id desc) filter (where p.row_no <= p_limit), '[]'::jsonb),
         (array_agg(p.paid_at order by p.paid_at desc, p.id desc) filter (where p.row_no <= p_limit))[p_limit],
         (array_agg(p.id order by p.paid_at desc, p.id desc) filter (where p.row_no <= p_limit))[p_limit],
         count(*) > p_limit
  into page_items, last_paid_at, last_id, has_more
  from (
    select p.id, p.paid_on, p.paid_at,
      row_number() over (order by p.paid_at desc, p.id desc) as row_no,
      jsonb_build_object('id', p.id, 'fee_id', p.fee_id, 'amount', p.amount,
        'payment_method', p.payment_method, 'paid_on', p.paid_on, 'paid_at', p.paid_at,
        'reference', p.reference, 'recorded_by', p.recorded_by,
        'voided_at', p.voided_at, 'void_reason', p.void_reason,
        'fee', jsonb_build_object('description', f.description,
          'member', case when m.id is null then null else jsonb_build_object('full_name', m.full_name, 'member_code', m.member_code) end)) as payload
    from public.gym_payments p join public.gym_fees f on f.id = p.fee_id
    left join public.gym_members m on m.id = f.member_id
    where (p_from is null or p.paid_on >= p_from) and (p_to is null or p.paid_on <= p_to)
      and (search_text = '' or strpos(lower(concat_ws(' ', m.full_name, m.member_code, f.description, p.reference, p.payment_method)), search_text) > 0)
      and (p_after_id is null or (p.paid_at, p.id) < (p_after_paid_at, p_after_id))
    order by p.paid_at desc, p.id desc limit p_limit + 1
  ) p;
  return jsonb_build_object('items', page_items, 'total', total_rows, 'totalAmount', total_amount,
    'hasMore', coalesce(has_more, false),
    'nextCursor', case when coalesce(has_more, false) then jsonb_build_object('paidAt', last_paid_at, 'id', last_id) else null end);
end;
$$;
revoke all on function public.gym_admin_payment_page(text, date, date, integer, timestamptz, uuid) from public, anon;
grant execute on function public.gym_admin_payment_page(text, date, date, integer, timestamptz, uuid) to authenticated;

create or replace function public.gym_admin_attendance_summary(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare rows jsonb; total_rows bigint;
begin
  if not public.is_gym_admin() then raise exception 'Not authorized' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'Invalid report period' using errcode = '22023';
  end if;
  select count(*) into total_rows from public.gym_attendance where attendance_date between p_from and p_to;
  select coalesce(jsonb_agg(jsonb_build_object('day', totals.attendance_date, 'count', totals.row_count)
      order by totals.attendance_date), '[]'::jsonb)
    into rows from (select attendance_date, count(*) as row_count from public.gym_attendance
      where attendance_date between p_from and p_to group by attendance_date) totals;
  return jsonb_build_object('total', total_rows, 'dailyCounts', rows);
end;
$$;
revoke all on function public.gym_admin_attendance_summary(date, date) from public, anon;
grant execute on function public.gym_admin_attendance_summary(date, date) to authenticated;

create index if not exists gym_payments_cursor_idx
  on public.gym_payments (paid_on desc, paid_at desc, id desc);
create index if not exists gym_payments_paid_at_cursor_idx
  on public.gym_payments (paid_at desc, id desc);
