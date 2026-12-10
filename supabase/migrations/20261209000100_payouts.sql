-- Doorway: phase 8, weekly payouts and "Driver at fault" refunds (D99, D100).
--
-- The ledger (D29) already holds every fare, commission and correction. This
-- adds the weekly run: staff prepare last week's payouts (Monday to Sunday,
-- India time), send each by bank transfer or UPI, and record the bank's
-- reference (D30). A payout settles the ledger entries it was made from, so
-- nothing is paid twice; a negative balance waits for later weeks. Drivers
-- see all of it in Doorway Partner's Earnings.
--
-- Messages raised with SQLSTATE RT001 are shown to people as they are (D56).

-- ---------------------------------------------------------------------------
-- Bank details: a sensible account number, and every change on record
-- ---------------------------------------------------------------------------

alter table public.driver_payout_accounts
  add constraint driver_payout_accounts_account_digits check (bank_account_number ~ '^[0-9]{9,18}$'),
  add constraint driver_payout_accounts_holder_length check (char_length(btrim(account_holder_name)) between 2 and 80);

-- Changed bank details are how a stolen account would steal a payout, so each
-- change is logged (IDs only, D60) and staff see when they last changed.
create function private.payout_account_logged()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity, entity_id)
  values ((select auth.uid()), case when tg_op = 'INSERT' then 'payout_account.added' else 'payout_account.changed' end,
          'driver_payout_accounts', new.driver_id::text);
  return new;
end;
$$;

create trigger driver_payout_accounts_logged
  after insert or update on public.driver_payout_accounts
  for each row execute function private.payout_account_logged();

-- ---------------------------------------------------------------------------
-- Refunds staff decide on can be taken from the driver (D87, D100)
-- ---------------------------------------------------------------------------

-- The refund a ledger entry deducts, when staff found the driver at fault.
alter table public.ledger_entries
  add column refund_id uuid references public.refunds (id) on delete restrict,
  add constraint ledger_entries_one_per_refund unique (refund_id),
  add constraint ledger_entries_refund_is_reversal check (refund_id is null or entry_type = 'refund_reversal');

drop function public.refund_by_staff(uuid, integer, text, uuid);

-- A refund staff decide on (a complaint, a goodwill gesture): any amount up
-- to what was paid and not yet refunded. By default it comes from Doorway's
-- share. With p_driver_at_fault the same amount is taken from the trip
-- driver's earnings at once, as a ledger entry carrying the reason, which the
-- driver sees in Earnings. Called by the payments function, which then sends
-- the refund to Razorpay.
create function public.refund_by_staff(
  p_booking_id uuid,
  p_amount_paise integer,
  p_note text,
  p_user_id uuid,
  p_driver_at_fault boolean default false
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_payment uuid;
  v_left integer;
  v_id uuid;
  v_leg uuid;
  v_trip uuid;
  v_driver uuid;
begin
  if not exists (select 1 from public.user_roles where user_id = p_user_id and role = 'admin') then
    raise exception 'Only staff can do this.' using errcode = 'RT001';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then
    raise exception 'Say why this refund is given (5 to 300 characters).' using errcode = 'RT001';
  end if;
  if coalesce(p_amount_paise, 0) <= 0 then
    raise exception 'Give an amount above zero.' using errcode = 'RT001';
  end if;

  -- One refund at a time per booking, so two staff cannot both refund the same rupees.
  perform 1 from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'This booking could not be found.' using errcode = 'RT001';
  end if;

  select pay.id, pay.amount_paise - coalesce((select sum(r.amount_paise) from public.refunds r where r.payment_id = pay.id), 0)
    into v_payment, v_left
  from public.payments pay
  where pay.booking_id = p_booking_id and pay.status = 'captured'
  order by 2 desc
  limit 1;

  if v_payment is null then
    raise exception 'Nothing was paid for this booking.' using errcode = 'RT001';
  end if;
  if p_amount_paise > v_left then
    raise exception 'At most % can be refunded on this payment.', private.format_rupees(v_left) using errcode = 'RT001';
  end if;

  insert into public.refunds (payment_id, booking_id, amount_paise, reason, note, initiated_by)
  values (v_payment, p_booking_id, p_amount_paise, 'admin_decision', btrim(p_note), p_user_id)
  returning id into v_id;

  if coalesce(p_driver_at_fault, false) then
    select l.id, t.id, t.driver_id into v_leg, v_trip, v_driver
    from public.booking_legs l
    join public.trips t on t.id = l.trip_id
    where l.booking_id = p_booking_id
    order by l.seq
    limit 1;
    insert into public.ledger_entries (driver_id, entry_type, amount_paise, trip_id, booking_leg_id, refund_id, note, created_by)
    values (v_driver, 'refund_reversal', -p_amount_paise, v_trip, v_leg, v_id, 'Driver at fault: ' || btrim(p_note), p_user_id);
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, after)
  values (p_user_id, case when coalesce(p_driver_at_fault, false) then 'refund.decided_by_staff.driver_at_fault' else 'refund.decided_by_staff' end,
          'refunds', v_id::text, jsonb_build_object('status', 'pending'));
  return v_id;
end;
$$;

revoke execute on function public.refund_by_staff(uuid, integer, text, uuid, boolean) from public, anon, authenticated;

-- Support's booking page marks a refund taken from the driver (D100).
create or replace function public.booking_admin_view(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform private.require_admin();
  select jsonb_build_object(
    'id', b.id,
    'code', b.code,
    'status', b.status,
    'passenger_id', b.passenger_id,
    'passenger_name', p.full_name,
    'passenger_phone', p.phone,
    'contact_phone', b.contact_phone,
    'total_paise', b.total_paise,
    'fare_paise', b.fare_paise,
    'gst_paise', b.gst_paise,
    'commission_paise', b.commission_paise,
    'cancellation_fee_paise', b.cancellation_fee_paise,
    'refund_paise', b.refund_paise,
    'created_at', b.created_at,
    'confirmed_at', b.confirmed_at,
    'cancelled_at', b.cancelled_at,
    'cancelled_by', b.cancelled_by,
    'cancel_reason', b.cancel_reason,
    'trip_id', l.trip_id,
    'trip_label', private.trip_label(l.trip_id),
    'trip_status', t.status,
    'departure_at', t.departure_at,
    'pickup', ph.name,
    'pickup_at', ps.scheduled_at,
    'drop', dh.name,
    'seats', coalesce((
      select jsonb_agg(jsonb_build_object(
        'seat_code', ts.seat_code, 'name', bs.passenger_name, 'status', bs.status,
        'price_paise', bs.price_paise, 'refund_paise', bs.refund_paise, 'fee_paise', bs.cancellation_fee_paise
      ) order by ts.seat_no)
      from public.booking_seats bs join public.trip_seats ts on ts.id = bs.trip_seat_id
      where bs.booking_leg_id = l.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pay.id, 'provider_payment_id', pay.provider_payment_id, 'amount_paise', pay.amount_paise,
        'status', pay.status, 'method', pay.method, 'captured_at', pay.captured_at, 'created_at', pay.created_at
      ) order by pay.created_at)
      from public.payments pay where pay.booking_id = b.id
    ), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'amount_paise', r.amount_paise, 'reason', r.reason, 'status', r.status, 'note', r.note,
        'provider_refund_id', r.provider_refund_id, 'created_at', r.created_at, 'processed_at', r.processed_at,
        'by', case when r.initiated_by is null then null else private.person_label(r.initiated_by) end,
        'driver_at_fault', exists (select 1 from public.ledger_entries e where e.refund_id = r.id)
      ) order by r.created_at)
      from public.refunds r where r.booking_id = b.id
    ), '[]'::jsonb),
    'refundable_paise', (
      select coalesce(sum(pay.amount_paise), 0)
        - coalesce((select sum(r.amount_paise) from public.refunds r where r.booking_id = b.id), 0)
      from public.payments pay where pay.booking_id = b.id and pay.status = 'captured'
    ),
    'complaints', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status, 'category', c.category, 'created_at', c.created_at) order by c.created_at)
      from public.complaints c where c.booking_id = b.id
    ), '[]'::jsonb),
    'sos', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'created_at', a.created_at) order by a.created_at)
      from public.sos_alerts a where a.booking_id = b.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.bookings b
  join public.profiles p on p.id = b.passenger_id
  join lateral (select bl.* from public.booking_legs bl where bl.booking_id = b.id order by bl.seq limit 1) l on true
  join public.trips t on t.id = l.trip_id
  join public.trip_stops ps on ps.id = l.pickup_stop_id
  join public.hubs ph on ph.id = ps.hub_id
  join public.trip_stops ds on ds.id = l.drop_stop_id
  join public.hubs dh on dh.id = ds.hub_id
  where b.id = p_id;
  return v_result;
end;
$$;


-- ---------------------------------------------------------------------------
-- The weekly run (rule 9, D30, D99)
-- ---------------------------------------------------------------------------

-- The Sunday that ended the last full week, India time.
create function private.last_week_end()
returns date
language sql
stable
set search_path = ''
as $$
  select d - extract(isodow from d)::integer
  from (select (now() at time zone 'Asia/Kolkata')::date as d) x;
$$;

-- Ledger entries no payout has settled yet. A payout's own entry is settled
-- by its payout, so this is what the driver is owed (or owes, if negative).
create function private.unsettled_entries(p_driver_id uuid, p_before timestamptz)
returns setof public.ledger_entries
language sql
stable
security definer
set search_path = ''
as $$
  select e.* from public.ledger_entries e
  where e.driver_id = p_driver_id
    and e.created_at < p_before
    and not exists (select 1 from public.payout_items i where i.ledger_entry_id = e.id);
$$;

-- Makes a pending payout for every driver owed money for entries up to the
-- end of the given week (a Sunday; by default the last full week). Earlier
-- weeks' unsettled entries are included, and a balance of zero or less makes
-- no payout, so a deduction is carried to the next week. A driver who already
-- has a payout for that week is skipped, so pressing it twice changes nothing.
-- Returns how many payouts were made.
create function public.payouts_prepare(p_week_end date default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_end date := coalesce(p_week_end, private.last_week_end());
  v_start date := v_end - 6;
  v_cutoff timestamptz := (v_end + 1)::timestamp at time zone 'Asia/Kolkata';
  v_driver uuid;
  v_amount integer;
  v_payout uuid;
  v_made integer := 0;
begin
  perform private.require_admin();
  if extract(isodow from v_end) <> 7 then
    raise exception 'A payout week ends on a Sunday.' using errcode = 'RT001';
  end if;
  if v_end > private.last_week_end() then
    raise exception 'That week has not ended yet.' using errcode = 'RT001';
  end if;

  -- One run at a time.
  perform pg_advisory_xact_lock(hashtext('payouts_prepare'));

  for v_driver in
    select distinct e.driver_id from public.ledger_entries e
    where e.created_at < v_cutoff
      and not exists (select 1 from public.payout_items i where i.ledger_entry_id = e.id)
      and not exists (
        select 1 from public.payouts p
        where p.driver_id = e.driver_id and p.period_start = v_start and p.period_end = v_end
      )
  loop
    select coalesce(sum(u.amount_paise), 0) into v_amount from private.unsettled_entries(v_driver, v_cutoff) u;
    continue when v_amount <= 0;

    insert into public.payouts (driver_id, period_start, period_end, amount_paise)
    values (v_driver, v_start, v_end, v_amount)
    returning id into v_payout;
    insert into public.payout_items (payout_id, ledger_entry_id)
    select v_payout, u.id from private.unsettled_entries(v_driver, v_cutoff) u;
    insert into public.audit_log (actor_id, action, entity, entity_id, after)
    values ((select auth.uid()), 'payout.prepared', 'payouts', v_payout::text, jsonb_build_object('status', 'pending'));
    v_made := v_made + 1;
  end loop;
  return v_made;
end;
$$;

-- Staff sent the money: record the bank's or UPI reference. The payout's own
-- ledger entry brings the driver's balance down by what was sent.
create function public.payout_mark_paid(p_payout_id uuid, p_reference text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_payout public.payouts;
  v_entry bigint;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_reference, ''))) not between 6 and 40 then
    raise exception 'Give the bank or UPI reference of the transfer (6 to 40 characters).' using errcode = 'RT001';
  end if;
  select * into v_payout from public.payouts where id = p_payout_id for update;
  if not found then
    raise exception 'This payout could not be found.' using errcode = 'RT001';
  end if;
  if v_payout.status <> 'pending' then
    raise exception 'Only a payout waiting to be sent can be marked paid.' using errcode = 'RT001';
  end if;

  update public.payouts
  set status = 'paid', bank_reference = btrim(p_reference), paid_at = now(), paid_by = (select auth.uid())
  where id = p_payout_id;
  insert into public.ledger_entries (driver_id, entry_type, amount_paise, note, created_by)
  values (v_payout.driver_id, 'payout', -v_payout.amount_paise,
          'Payout for ' || to_char(v_payout.period_start, 'DD/MM') || ' to ' || to_char(v_payout.period_end, 'DD/MM/YYYY'),
          (select auth.uid()))
  returning id into v_entry;
  insert into public.payout_items (payout_id, ledger_entry_id) values (p_payout_id, v_entry);
  insert into public.audit_log (actor_id, action, entity, entity_id, before, after)
  values ((select auth.uid()), 'payout.paid', 'payouts', p_payout_id::text,
          jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'paid'));
end;
$$;

-- A payout that will not be sent this week: the transfer failed (wrong
-- account) or staff hold it. Its entries are released, so the next week's run
-- pays them, once the driver has fixed their details.
create function public.payout_release(p_payout_id uuid, p_failed boolean, p_note text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status public.payout_status;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_note, ''))) not between 5 and 300 then
    raise exception 'Say why this payout is not sent (5 to 300 characters).' using errcode = 'RT001';
  end if;
  select status into v_status from public.payouts where id = p_payout_id for update;
  if not found then
    raise exception 'This payout could not be found.' using errcode = 'RT001';
  end if;
  if v_status <> 'pending' then
    raise exception 'Only a payout waiting to be sent can be stopped.' using errcode = 'RT001';
  end if;

  delete from public.payout_items where payout_id = p_payout_id;
  update public.payouts
  set status = case when p_failed then 'failed'::public.payout_status else 'cancelled'::public.payout_status end,
      note = btrim(p_note)
  where id = p_payout_id;
  insert into public.audit_log (actor_id, action, entity, entity_id, before, after)
  values ((select auth.uid()), case when p_failed then 'payout.failed' else 'payout.cancelled' end, 'payouts', p_payout_id::text,
          jsonb_build_object('status', 'pending'), jsonb_build_object('status', case when p_failed then 'failed' else 'cancelled' end));
end;
$$;

-- The dashboard's Payouts page: the week to prepare, payouts by status with
-- where to send them, and what each driver is owed so far.
create function public.payouts_admin_view()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_end date := private.last_week_end();
begin
  perform private.require_admin();
  return jsonb_build_object(
    'week_start', v_end - 6,
    'week_end', v_end,
    'week_prepared', exists (select 1 from public.payouts where period_end = v_end),
    'payouts', coalesce((
      select jsonb_agg(row_to_json(x) order by x.sort_group, x.created_at desc)
      from (
        select p.id, p.driver_id, private.person_label(p.driver_id) as driver_name, pr.phone as driver_phone,
               p.period_start, p.period_end, p.amount_paise, p.status, p.bank_reference, p.paid_at,
               case when p.paid_by is null then null else private.person_label(p.paid_by) end as paid_by,
               p.note, p.created_at,
               (select count(*) from public.payout_items i where i.payout_id = p.id) as entries,
               a.account_holder_name, a.bank_account_number, a.ifsc, a.upi_vpa,
               a.updated_at as account_changed_at,
               case when p.status = 'pending' then 0 else 1 end as sort_group
        from public.payouts p
        join public.profiles pr on pr.id = p.driver_id
        left join public.driver_payout_accounts a on a.driver_id = p.driver_id
        where p.status = 'pending' or p.created_at > now() - interval '60 days'
        order by case when p.status = 'pending' then 0 else 1 end, p.created_at desc
        limit 200
      ) x
    ), '[]'::jsonb),
    'balances', coalesce((
      select jsonb_agg(row_to_json(b) order by b.owed_paise desc)
      from (
        select e.driver_id, private.person_label(e.driver_id) as driver_name, sum(e.amount_paise)::integer as owed_paise,
               exists (select 1 from public.driver_payout_accounts a where a.driver_id = e.driver_id) as has_account
        from public.ledger_entries e
        where not exists (select 1 from public.payout_items i where i.ledger_entry_id = e.id)
        group by e.driver_id
        having sum(e.amount_paise) <> 0
      ) b
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- The driver's Earnings tab
-- ---------------------------------------------------------------------------

-- What the signed-in driver is owed, what is on its way, their recent ledger
-- entries (with the trip and the reason for any deduction) and payouts.
create function public.my_earnings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not exists (select 1 from public.drivers where user_id = v_uid) then
    raise exception 'Only drivers have earnings.' using errcode = 'RT001';
  end if;
  return jsonb_build_object(
    -- Not yet in any payout: what next week's run will pay (or hold back).
    'unsettled_paise', (
      select coalesce(sum(e.amount_paise), 0) from public.ledger_entries e
      where e.driver_id = v_uid and not exists (select 1 from public.payout_items i where i.ledger_entry_id = e.id)
    ),
    'pending_paise', (
      select coalesce(sum(p.amount_paise), 0) from public.payouts p where p.driver_id = v_uid and p.status = 'pending'
    ),
    'paid_total_paise', (
      select coalesce(sum(p.amount_paise), 0) from public.payouts p where p.driver_id = v_uid and p.status = 'paid'
    ),
    'entries', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc, x.id desc)
      from (
        select e.id, e.entry_type, e.amount_paise, e.note, e.created_at, e.trip_id,
               case when e.trip_id is null then null else private.trip_label(e.trip_id) end as trip_label,
               t.departure_at
        from public.ledger_entries e
        left join public.trips t on t.id = e.trip_id
        where e.driver_id = v_uid
        order by e.created_at desc, e.id desc
        limit 100
      ) x
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(row_to_json(x) order by x.period_end desc, x.created_at desc)
      from (
        select p.id, p.period_start, p.period_end, p.amount_paise, p.status, p.bank_reference, p.paid_at, p.note, p.created_at
        from public.payouts p
        where p.driver_id = v_uid
        order by p.period_end desc, p.created_at desc
        limit 30
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- The overview counts payouts waiting to be sent (D83)
-- ---------------------------------------------------------------------------

create or replace function public.ops_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_result jsonb;
begin
  perform private.require_admin();
  select jsonb_build_object(
    'sos_open', (select count(*) from public.sos_alerts where status = 'open'),
    'sos_oldest_open_at', (select min(created_at) from public.sos_alerts where status = 'open'),
    'sos_acknowledged', (select count(*) from public.sos_alerts where status = 'acknowledged'),
    'texts_not_delivered', (
      select count(*) from public.sms_messages
      where status in ('failed', 'not_sent') and created_at > now() - interval '7 days'
    ),
    'oncall_set', (select oncall_phone is not null from public.alert_contacts),
    'backup_set', (select backup_phone is not null from public.alert_contacts),
    'complaints_open', (select count(*) from public.complaints where status in ('open', 'in_review')),
    'complaints_overdue', (
      select count(*) from public.complaints where status in ('open', 'in_review') and respond_by < now()
    ),
    'complaints_due_soon', (
      select count(*) from public.complaints
      where status in ('open', 'in_review') and respond_by between now() and now() + interval '6 hours'
    ),
    'complaints_unassigned', (select count(*) from public.complaints where status = 'open'),
    'kyc_drivers', (select count(*) from public.drivers where kyc_status = 'submitted'),
    'kyc_vehicles', (select count(*) from public.vehicles where status = 'pending'),
    'kyc_oldest_at', (select min(kyc_submitted_at) from public.drivers where kyc_status = 'submitted'),
    'refunds_to_send', (select count(*) from public.refunds where status = 'failed'),
    'refunds_to_send_paise', (select coalesce(sum(amount_paise), 0) from public.refunds where status = 'failed'),
    'payouts_to_send', (select count(*) from public.payouts where status = 'pending'),
    'payouts_to_send_paise', (select coalesce(sum(amount_paise), 0) from public.payouts where status = 'pending'),
    'payout_week_prepared', exists (select 1 from public.payouts where period_end = private.last_week_end()),
    'trips_today', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (
        select t.status, count(*) as n from public.trips t
        where (t.departure_at at time zone 'Asia/Kolkata')::date = v_today and t.status <> 'draft'
        group by t.status
      ) s
    ),
    'seats_today', (
      select count(*) from public.booking_seats bs
      join public.booking_legs l on l.id = bs.booking_leg_id
      join public.bookings b on b.id = l.booking_id
      join public.trips t on t.id = l.trip_id
      where (t.departure_at at time zone 'Asia/Kolkata')::date = v_today
        and bs.status = 'active' and b.status in ('confirmed', 'completed')
    ),
    'running_now', (select count(*) from public.trips where status = 'in_progress')
  ) into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on function private.last_week_end() from public, anon, authenticated;
revoke execute on function private.unsettled_entries(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.payouts_prepare(date) from public, anon;
revoke execute on function public.payout_mark_paid(uuid, text) from public, anon;
revoke execute on function public.payout_release(uuid, boolean, text) from public, anon;
revoke execute on function public.payouts_admin_view() from public, anon;
revoke execute on function public.my_earnings() from public, anon;

grant execute on function public.payouts_prepare(date) to authenticated;
grant execute on function public.payout_mark_paid(uuid, text) to authenticated;
grant execute on function public.payout_release(uuid, boolean, text) to authenticated;
grant execute on function public.payouts_admin_view() to authenticated;
grant execute on function public.my_earnings() to authenticated;
