-- Routo: phase 5, payments, cancellations and refunds (D71 to D75).
--
-- Razorpay is reached only by the Edge Functions in supabase/functions. They
-- call the payment_* and *_cancel functions below with the service role; app
-- clients cannot call them (D31). Everything that decides money happens here,
-- in one transaction per step:
--   * payment_prepare / payment_record_order: an order for a held booking;
--     starting to pay extends the hold once, to payment_window_minutes.
--   * payment_confirm: a verified payment confirms the booking and books its
--     seats; if the hold had lapsed and the seats were taken meanwhile, the
--     payment is refunded in full (refund reason paid_after_hold_expired).
--   * booking_cancel / trip_cancel: rule 8, seat by seat, with refunds.
-- hold_seats() gains the limits approved in D67.
--
-- Messages raised with SQLSTATE RT001 are shown to people as they are (D56).

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

alter table public.platform_settings
  add column max_held_seats_per_account integer not null default 6,
  add column unpaid_holds_per_trip_limit integer not null default 3,
  add column unpaid_hold_block_hours integer not null default 6,
  add column payment_window_minutes integer not null default 10,
  add constraint platform_settings_max_held_seats_range check (max_held_seats_per_account between 1 and 30),
  add constraint platform_settings_unpaid_holds_range check (unpaid_holds_per_trip_limit between 1 and 20),
  add constraint platform_settings_unpaid_block_range check (unpaid_hold_block_hours between 1 and 72),
  add constraint platform_settings_payment_window_range check (payment_window_minutes between 1 and 30);

-- At most one order waiting to be paid per booking, so retrying reuses it.
create unique index payments_one_open_order_per_booking
  on public.payments (booking_id)
  where status = 'created';

-- A passenger who pays twice for the same booking gets the second payment back.
alter type public.refund_reason add value if not exists 'duplicate_payment';

-- ---------------------------------------------------------------------------
-- D67: limits on holding seats without paying
-- ---------------------------------------------------------------------------

-- Holds on a trip that ended without payment in the last 24 hours: lapsed, or
-- let go by the passenger. A hold replaced by a new choice does not count.
create function private.unpaid_holds_on_trip(p_user uuid, p_trip_id uuid)
returns table (holds integer, last_ended_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer, max(coalesce(b.cancelled_at, b.hold_expires_at))
  from public.bookings b
  where b.passenger_id = p_user
    and b.created_at > now() - interval '24 hours'
    and exists (select 1 from public.booking_legs l where l.booking_id = b.id and l.trip_id = p_trip_id)
    and (
      b.status = 'expired'
      or (b.status = 'pending_payment' and b.hold_expires_at <= now())
      or (b.status = 'cancelled' and b.cancel_reason = 'Released before payment')
    );
$$;

-- Seats the passenger holds right now on other trips (lapsed holds excluded).
create function private.seats_held_elsewhere(p_user uuid, p_trip_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.bookings b
  join public.booking_legs l on l.booking_id = b.id
  join public.booking_seats bs on bs.booking_leg_id = l.id and bs.status = 'active'
  where b.passenger_id = p_user
    and b.status = 'pending_payment'
    and b.hold_expires_at > now()
    and l.trip_id <> p_trip_id;
$$;

/** "16:40", or "Thu 3 Dec, 16:40" when it is not today, in Indian time. */
create function private.india_when(p_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when (p_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date
      then to_char(p_at at time zone 'Asia/Kolkata', 'HH24:MI')
    else to_char(p_at at time zone 'Asia/Kolkata', 'Dy FMDD Mon, HH24:MI')
  end;
$$;

-- hold_seats() as in Phase 4 (D64), with the limits of D67 checked after the
-- passenger's earlier hold on this trip has been replaced.
create or replace function public.hold_seats(
  p_trip_id uuid,
  p_pickup_stop_id uuid,
  p_drop_stop_id uuid,
  p_passengers jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_full_name text;
  v_phone text;
  v_trip record;
  v_pickup_at timestamptz;
  v_drop_at timestamptz;
  v_settings record;
  v_count integer;
  v_codes text;
  v_booking_id uuid;
  v_leg_id uuid;
  v_expires timestamptz;
  v_total integer;
  v_fare integer;
  v_gst integer;
  v_commission integer;
  v_limit integer;
  v_block_hours integer;
  v_max_seats integer;
  v_unpaid integer;
  v_last_ended timestamptz;
  v_elsewhere integer;
begin
  if v_uid is null then
    raise exception 'Sign in to hold seats.' using errcode = 'RT001';
  end if;

  select p.full_name, p.phone into v_full_name, v_phone from public.profiles p where p.id = v_uid;
  if v_full_name is null then
    raise exception 'Complete your profile before holding seats.' using errcode = 'RT001';
  end if;

  -- The passengers, one per seat ---------------------------------------------
  if jsonb_typeof(p_passengers) is distinct from 'array'
     or jsonb_array_length(p_passengers) not between 1 and 6 then
    raise exception 'Choose between 1 and 6 seats.' using errcode = 'RT001';
  end if;

  if exists (select 1 from private.hold_request(p_passengers, p_trip_id) where seat_id is null)
     or (select count(distinct seat_id) from private.hold_request(p_passengers, p_trip_id)) <> jsonb_array_length(p_passengers) then
    raise exception 'Each passenger needs a seat of their own.' using errcode = 'RT001';
  end if;
  if exists (select 1 from private.hold_request(p_passengers, p_trip_id) where name is null or char_length(name) not between 2 and 80) then
    raise exception 'Enter each passenger''s name.' using errcode = 'RT001';
  end if;
  if exists (select 1 from private.hold_request(p_passengers, p_trip_id) where gender is null) then
    raise exception 'Choose each passenger''s gender.' using errcode = 'RT001';
  end if;
  if exists (select 1 from private.hold_request(p_passengers, p_trip_id) where women_only_adjacent and gender <> 'female') then
    raise exception 'Only a woman passenger can ask for women-only neighbours.' using errcode = 'RT001';
  end if;

  -- The trip and the stops ---------------------------------------------------
  -- FOR SHARE: the trip cannot be changed or cancelled while seats are held.
  select t.id, t.driver_id, t.status, t.booking_mode, t.booking_closes_at
  into v_trip
  from public.trips t
  where t.id = p_trip_id
  for share;

  if not found or v_trip.status = 'draft' then
    raise exception 'This trip is not available.' using errcode = 'RT001';
  end if;
  if v_trip.status <> 'scheduled' or v_trip.booking_closes_at <= now() then
    raise exception 'Bookings for this trip have closed.' using errcode = 'RT001';
  end if;
  if v_trip.booking_mode <> 'seat' then
    raise exception 'This vehicle is booked whole, not seat by seat.' using errcode = 'RT001';
  end if;
  if v_trip.driver_id = v_uid then
    raise exception 'You cannot hold seats on your own trip.' using errcode = 'RT001';
  end if;

  select s.scheduled_at into v_pickup_at
  from public.trip_stops s
  where s.id = p_pickup_stop_id and s.trip_id = p_trip_id and s.kind = 'pickup';
  select s.scheduled_at into v_drop_at
  from public.trip_stops s
  where s.id = p_drop_stop_id and s.trip_id = p_trip_id and s.kind = 'drop';
  if v_pickup_at is null or v_drop_at is null then
    raise exception 'Choose a pickup and a drop point on this trip.' using errcode = 'RT001';
  end if;
  if v_drop_at <= v_pickup_at then
    raise exception 'The drop point must come after the pickup point.' using errcode = 'RT001';
  end if;

  -- One hold at a time per trip ----------------------------------------------
  -- Every hold on a trip locks all its seats (at most six), always in seat
  -- order, so two holds on the same trip queue instead of deadlocking (D17).
  perform 1
  from public.trip_seats ts
  where ts.trip_id = p_trip_id
  order by ts.seat_no
  for update;

  perform private.release_expired_holds(p_trip_id);

  -- Choosing again replaces the passenger's earlier hold on this trip.
  perform private.release_booking(b.id, 'cancelled', 'Replaced by a new hold')
  from public.bookings b
  where b.passenger_id = v_uid
    and b.status = 'pending_payment'
    and exists (select 1 from public.booking_legs l where l.booking_id = b.id and l.trip_id = p_trip_id);

  -- D67: limits on holding without paying ---------------------------------------
  select ps.unpaid_holds_per_trip_limit, ps.unpaid_hold_block_hours, ps.max_held_seats_per_account
  into v_limit, v_block_hours, v_max_seats
  from public.platform_settings ps;

  -- Someone who keeps holding seats on this trip without paying waits a while.
  select u.holds, u.last_ended_at into v_unpaid, v_last_ended from private.unpaid_holds_on_trip(v_uid, p_trip_id) u;
  if v_unpaid >= v_limit and v_last_ended + make_interval(hours => v_block_hours) > now() then
    raise exception 'You have held seats on this trip % times without paying. You can hold seats on it again after %.',
      v_unpaid, private.india_when(v_last_ended + make_interval(hours => v_block_hours))
      using errcode = 'RT001';
  end if;

  -- Nobody holds more than a set number of seats at once, across all trips.
  v_elsewhere := private.seats_held_elsewhere(v_uid, p_trip_id);
  if v_elsewhere + jsonb_array_length(p_passengers) > v_max_seats then
    if v_elsewhere = 0 then
      raise exception 'You can hold up to % seats at a time.', v_max_seats using errcode = 'RT001';
    end if;
    raise exception 'You can hold up to % seats at a time, and you already hold % on other trips. Pay for them or let some go first.',
      v_max_seats, v_elsewhere
      using errcode = 'RT001';
  end if;

  -- The seats ----------------------------------------------------------------
  if exists (select 1 from private.hold_request(p_passengers, p_trip_id) where seat_code is null) then
    raise exception 'Choose seats on this trip.' using errcode = 'RT001';
  end if;

  select string_agg(ts.seat_code, ', ' order by ts.seat_no), count(*)
  into v_codes, v_count
  from public.trip_seats ts
  join private.hold_request(p_passengers, p_trip_id) r on r.seat_id = ts.id
  where ts.status = 'blocked';
  if v_count > 0 then
    raise exception '% not for sale on this trip. Choose another seat.',
      case when v_count = 1 then 'Seat ' || v_codes || ' is' else 'Seats ' || v_codes || ' are' end
      using errcode = 'RT001';
  end if;

  select string_agg(ts.seat_code, ', ' order by ts.seat_no), count(*)
  into v_codes, v_count
  from public.trip_seats ts
  join private.hold_request(p_passengers, p_trip_id) r on r.seat_id = ts.id
  where ts.status <> 'available'
     or exists (select 1 from private.trip_occupants(p_trip_id) o where o.trip_seat_id = ts.id);
  if v_count > 0 then
    raise exception '% just taken by someone else. Choose another seat.',
      case when v_count = 1 then 'Seat ' || v_codes || ' was' else 'Seats ' || v_codes || ' were' end
      using errcode = 'RT001';
  end if;

  -- Women-only neighbours (D65): checked against other people's bookings.
  select string_agg(r.seat_code, ', ' order by r.seat_code), count(*)
  into v_codes, v_count
  from private.hold_request(p_passengers, p_trip_id) r
  where r.gender <> 'female'
    and exists (
      select 1
      from private.trip_neighbours(p_trip_id) nb
      join private.trip_occupants(p_trip_id) o on o.seat_code = nb.neighbour_code
      where nb.seat_code = r.seat_code and o.women_only_adjacent
    );
  if v_count > 0 then
    raise exception '% next to a woman who asked for women-only neighbours. Choose another seat.',
      case when v_count = 1 then 'Seat ' || v_codes || ' is' else 'Seats ' || v_codes || ' are' end
      using errcode = 'RT001';
  end if;

  select string_agg(r.seat_code, ', ' order by r.seat_code), count(*)
  into v_codes, v_count
  from private.hold_request(p_passengers, p_trip_id) r
  where r.women_only_adjacent
    and exists (
      select 1
      from private.trip_neighbours(p_trip_id) nb
      join private.trip_occupants(p_trip_id) o on o.seat_code = nb.neighbour_code
      where nb.seat_code = r.seat_code and o.passenger_gender <> 'female'
    );
  if v_count > 0 then
    raise exception '% next to a passenger who is not a woman. Choose another seat, or turn off women-only neighbours.',
      case when v_count = 1 then 'Seat ' || v_codes || ' is' else 'Seats ' || v_codes || ' are' end
      using errcode = 'RT001';
  end if;

  -- The booking, waiting for payment ------------------------------------------
  select ps.gst_rate_bps, ps.commission_bps, ps.seat_hold_minutes
  into v_settings
  from public.platform_settings ps;

  v_expires := now() + make_interval(mins => v_settings.seat_hold_minutes);

  select sum(r.price_paise), sum(sp.fare_paise), sum(sp.gst_paise), sum(sp.commission_paise)
  into v_total, v_fare, v_gst, v_commission
  from private.hold_request(p_passengers, p_trip_id) r
  cross join lateral private.split_price(r.price_paise, v_settings.gst_rate_bps, v_settings.commission_bps) sp;

  insert into public.bookings (
    passenger_id, contact_phone, status,
    total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise,
    gst_rate_bps, commission_bps, hold_expires_at
  )
  values (
    v_uid, v_phone, 'pending_payment',
    v_total, v_fare, v_gst, v_commission, v_fare - v_commission,
    v_settings.gst_rate_bps, v_settings.commission_bps, v_expires
  )
  returning id into v_booking_id;

  insert into public.booking_legs (
    booking_id, trip_id, pickup_stop_id, drop_stop_id,
    total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise
  )
  values (
    v_booking_id, p_trip_id, p_pickup_stop_id, p_drop_stop_id,
    v_total, v_fare, v_gst, v_commission, v_fare - v_commission
  )
  returning id into v_leg_id;

  insert into public.booking_seats (
    booking_leg_id, trip_id, trip_seat_id, passenger_name, passenger_gender, women_only_adjacent,
    price_paise, fare_paise, gst_paise, commission_paise
  )
  select v_leg_id, p_trip_id, r.seat_id, r.name, r.gender, r.women_only_adjacent,
         r.price_paise, sp.fare_paise, sp.gst_paise, sp.commission_paise
  from private.hold_request(p_passengers, p_trip_id) r
  cross join lateral private.split_price(r.price_paise, v_settings.gst_rate_bps, v_settings.commission_bps) sp;

  update public.trip_seats ts
  set status = 'held', booking_id = v_booking_id, held_until = v_expires
  from private.hold_request(p_passengers, p_trip_id) r
  where ts.id = r.seat_id;

  return v_booking_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Paying
-- ---------------------------------------------------------------------------

-- What to charge for a held booking, checked for the passenger asking.
-- Returns an order already created for it, so a retry reuses it.
create function public.payment_prepare(p_booking_id uuid, p_user_id uuid)
returns table (
  amount_paise integer,
  booking_code text,
  contact_phone text,
  passenger_name text,
  open_order_id text,
  hold_expires_at timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_booking public.bookings;
begin
  select * into v_booking from public.bookings b where b.id = p_booking_id and b.passenger_id = p_user_id;
  if not found then
    raise exception 'This booking is not one of yours.' using errcode = 'RT001';
  end if;
  if v_booking.status = 'confirmed' then
    raise exception 'This booking is already paid for.' using errcode = 'RT001';
  end if;
  if v_booking.status <> 'pending_payment' or v_booking.hold_expires_at <= now() then
    raise exception 'These seats are no longer held. Choose seats again.' using errcode = 'RT001';
  end if;

  return query
  select v_booking.total_paise, v_booking.code, v_booking.contact_phone, p.full_name,
         (select pay.provider_order_id from public.payments pay where pay.booking_id = v_booking.id and pay.status = 'created'),
         v_booking.hold_expires_at
  from public.profiles p
  where p.id = v_booking.passenger_id;
end;
$$;

-- Records the provider's order and, the first time, extends the hold so the
-- passenger has payment_window_minutes to pay. Returns the new expiry.
create function public.payment_record_order(p_booking_id uuid, p_order_id text, p_amount_paise integer)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
  v_window integer;
  v_until timestamptz;
  v_trip_id uuid;
begin
  select l.trip_id into v_trip_id from public.booking_legs l where l.booking_id = p_booking_id limit 1;
  -- Same lock order as hold_seats(): the trip's seats first.
  perform 1 from public.trip_seats ts where ts.trip_id = v_trip_id order by ts.seat_no for update;

  select * into v_booking from public.bookings b where b.id = p_booking_id for update;
  if not found or v_booking.status <> 'pending_payment' or v_booking.hold_expires_at <= now() then
    raise exception 'These seats are no longer held. Choose seats again.' using errcode = 'RT001';
  end if;
  if p_amount_paise <> v_booking.total_paise then
    raise exception 'Order amount % does not match booking total %', p_amount_paise, v_booking.total_paise
      using errcode = 'check_violation';
  end if;

  v_until := v_booking.hold_expires_at;
  if not exists (select 1 from public.payments pay where pay.booking_id = p_booking_id) then
    select ps.payment_window_minutes into v_window from public.platform_settings ps;
    v_until := greatest(v_booking.hold_expires_at, now() + make_interval(mins => v_window));
    update public.bookings set hold_expires_at = v_until where id = p_booking_id;
    update public.trip_seats set held_until = v_until where booking_id = p_booking_id and status = 'held';
  end if;

  insert into public.payments (booking_id, provider_order_id, amount_paise, status)
  values (p_booking_id, p_order_id, p_amount_paise, 'created');
  return v_until;
end;
$$;

-- A payment the provider confirmed (signature checked by the caller).
-- Idempotent: the app's confirmation and the webhook may both arrive.
-- Returns what happened, and the refund to send when the seats were lost.
create function public.payment_confirm(
  p_order_id text,
  p_payment_id text,
  p_amount_paise integer,
  p_method text default null,
  p_raw jsonb default null
)
returns table (outcome text, booking_id uuid, refund_id uuid, refund_paise integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_payment public.payments;
  v_booking public.bookings;
  v_trip_id uuid;
  v_lost integer;
  v_refund uuid;
begin
  select * into v_payment from public.payments pay where pay.provider = 'razorpay' and pay.provider_order_id = p_order_id;
  if not found then
    raise exception 'No payment is waiting for order %', p_order_id using errcode = 'no_data_found';
  end if;
  if p_amount_paise <> v_payment.amount_paise then
    raise exception 'Paid amount % does not match order amount %', p_amount_paise, v_payment.amount_paise
      using errcode = 'check_violation';
  end if;

  select l.trip_id into v_trip_id from public.booking_legs l where l.booking_id = v_payment.booking_id limit 1;
  perform 1 from public.trip_seats ts where ts.trip_id = v_trip_id order by ts.seat_no for update;
  select * into v_booking from public.bookings b where b.id = v_payment.booking_id for update;
  select * into v_payment from public.payments pay where pay.id = v_payment.id for update;

  -- Already handled: the same payment confirmed twice.
  if v_payment.status = 'captured' then
    return query
    select case when v_booking.status = 'confirmed' then 'already_confirmed' else 'already_refunded' end,
           v_booking.id, null::uuid, null::integer;
    return;
  end if;

  update public.payments
  set status = 'captured', provider_payment_id = p_payment_id, method = p_method, captured_at = now(),
      raw = coalesce(p_raw, raw)
  where id = v_payment.id;

  -- Paid twice for one booking: the booking stands on the first payment, this one goes back.
  if exists (
    select 1 from public.payments other
    where other.booking_id = v_booking.id and other.status = 'captured' and other.id <> v_payment.id
  ) then
    insert into public.refunds (payment_id, booking_id, amount_paise, reason, note)
    values (v_payment.id, v_booking.id, v_payment.amount_paise, 'duplicate_payment', 'Paid twice for the same booking')
    returning id into v_refund;
    return query select 'duplicate_refunded'::text, v_booking.id, v_refund, v_payment.amount_paise;
    return;
  end if;

  -- Lapsed holds on the trip are tidied first, so their seats are free to take back.
  perform private.release_expired_holds(v_trip_id);
  select * into v_booking from public.bookings b where b.id = v_booking.id;

  -- Seats this booking needs that someone else now holds or has booked.
  select count(*) into v_lost
  from public.booking_seats bs
  join public.booking_legs l on l.id = bs.booking_leg_id
  where l.booking_id = v_booking.id
    and exists (
      select 1 from private.trip_occupants(v_trip_id) o
      where o.trip_seat_id = bs.trip_seat_id and o.booking_id <> v_booking.id
    );

  if v_booking.status in ('pending_payment', 'expired') and v_lost = 0
     and exists (select 1 from public.trips t where t.id = v_trip_id and t.status = 'scheduled') then
    -- Paid in time, or late but the seats are still free: the booking stands.
    if v_booking.status = 'expired' then
      update public.booking_seats bs set status = 'active'
      from public.booking_legs l
      where l.id = bs.booking_leg_id and l.booking_id = v_booking.id and bs.status = 'released';
    end if;
    update public.bookings set status = 'confirmed', confirmed_at = now() where id = v_booking.id;
    update public.trip_seats ts
    set status = 'booked', booking_id = v_booking.id, held_until = null
    from public.booking_seats bs
    join public.booking_legs l on l.id = bs.booking_leg_id
    where l.booking_id = v_booking.id and ts.id = bs.trip_seat_id;
    return query select 'confirmed'::text, v_booking.id, null::uuid, null::integer;
    return;
  end if;

  -- Paid too late: the seats went to someone else, or the trip is no longer open.
  perform private.release_booking(v_booking.id, 'expired');
  insert into public.refunds (payment_id, booking_id, amount_paise, reason, note)
  values (v_payment.id, v_booking.id, v_payment.amount_paise, 'paid_after_hold_expired',
          'Paid after the hold ended and the seats were no longer free')
  returning id into v_refund;
  update public.bookings
  set refund_paise = v_payment.amount_paise
  where id = v_booking.id;
  return query select 'seats_lost'::text, v_booking.id, v_refund, v_payment.amount_paise;
end;
$$;

-- A payment the provider reports as failed. The hold stays; the passenger can try again.
create function public.payment_failed(p_order_id text, p_payment_id text, p_raw jsonb default null)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.payments
  set status = 'failed', provider_payment_id = coalesce(p_payment_id, provider_payment_id), raw = coalesce(p_raw, raw)
  where provider = 'razorpay' and provider_order_id = p_order_id and status = 'created';
$$;

-- ---------------------------------------------------------------------------
-- Cancelling (rule 8)
-- ---------------------------------------------------------------------------

-- The database's copy of quoteSeatCancellation() in packages/shared; a test
-- compares the two.
create function private.seat_cancellation(
  p_price integer,
  p_departure timestamptz,
  p_closes timestamptz,
  p_now timestamptz,
  p_by_driver boolean default false
)
returns table (tier text, fee_paise integer, refund_paise integer, forfeited_paise integer)
language sql
stable
set search_path = ''
as $$
  with s as (
    select cancellation_window_hours, cancellation_fee_bps, cancellation_fee_cap_paise, refund_after_booking_close
    from public.platform_settings
  )
  select
    case
      when p_by_driver then 'driver_cancelled'
      when p_now >= p_closes and not s.refund_after_booking_close then 'no_refund'
      when p_now < p_departure - make_interval(hours => s.cancellation_window_hours) then 'free'
      else 'fee'
    end,
    case
      when p_by_driver or (p_now >= p_closes and not s.refund_after_booking_close)
        or p_now < p_departure - make_interval(hours => s.cancellation_window_hours) then 0
      else least(((2 * p_price::bigint * s.cancellation_fee_bps + 10000) / 20000)::integer, s.cancellation_fee_cap_paise, p_price)
    end,
    case
      when p_by_driver then p_price
      when p_now >= p_closes and not s.refund_after_booking_close then 0
      when p_now < p_departure - make_interval(hours => s.cancellation_window_hours) then p_price
      else p_price - least(((2 * p_price::bigint * s.cancellation_fee_bps + 10000) / 20000)::integer, s.cancellation_fee_cap_paise, p_price)
    end,
    case when not p_by_driver and p_now >= p_closes and not s.refund_after_booking_close then p_price else 0 end
  from s;
$$;

-- What the passenger gets back if they cancel now, seat by seat. For the app,
-- before they confirm.
create function public.cancellation_quote(p_booking_id uuid)
returns table (seat_code text, price_paise integer, tier text, fee_paise integer, refund_paise integer)
language sql
stable
security definer
set search_path = ''
as $$
  select ts.seat_code, bs.price_paise, q.tier, q.fee_paise, q.refund_paise
  from public.bookings b
  join public.booking_legs l on l.booking_id = b.id
  join public.trips t on t.id = l.trip_id
  join public.booking_seats bs on bs.booking_leg_id = l.id and bs.status = 'active'
  join public.trip_seats ts on ts.id = bs.trip_seat_id
  cross join lateral private.seat_cancellation(bs.price_paise, t.departure_at, t.booking_closes_at, now()) q
  where b.id = p_booking_id
    and b.passenger_id = (select auth.uid())
    and b.status = 'confirmed'
  order by ts.seat_no;
$$;

-- Cancels a booking's active seats, with the refund each gets, and frees them.
-- Returns the refund to send (null when nothing is refunded).
create function private.cancel_booking_seats(
  p_booking_id uuid,
  p_by public.cancel_actor,
  p_reason text,
  p_by_driver boolean
)
returns table (refund_id uuid, refund_paise integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_fee integer;
  v_refund integer;
  v_payment uuid;
  v_refund_id uuid;
begin
  with q as (
    select bs.id, sc.fee_paise, sc.refund_paise
    from public.booking_seats bs
    join public.booking_legs l on l.id = bs.booking_leg_id
    join public.trips t on t.id = l.trip_id
    cross join lateral private.seat_cancellation(bs.price_paise, t.departure_at, t.booking_closes_at, now(), p_by_driver) sc
    where l.booking_id = p_booking_id and bs.status = 'active'
  ),
  done as (
    update public.booking_seats bs
    set status = 'cancelled', cancellation_fee_paise = q.fee_paise, refund_paise = q.refund_paise, cancelled_at = now()
    from q
    where bs.id = q.id
    returning q.fee_paise, q.refund_paise
  )
  select coalesce(sum(done.fee_paise), 0), coalesce(sum(done.refund_paise), 0) into v_fee, v_refund from done;

  update public.trip_seats set status = 'available', booking_id = null, held_until = null
  where booking_id = p_booking_id;

  update public.bookings
  set status = 'cancelled', cancelled_at = now(), cancelled_by = p_by, cancel_reason = p_reason,
      cancellation_fee_paise = cancellation_fee_paise + v_fee, refund_paise = refund_paise + v_refund
  where id = p_booking_id;

  select pay.id into v_payment from public.payments pay
  where pay.booking_id = p_booking_id and pay.status = 'captured'
  order by pay.captured_at
  limit 1;
  -- A booking confirmed without a payment (only by hand, in tests) has nothing to refund.
  if v_refund > 0 and v_payment is not null then
    insert into public.refunds (payment_id, booking_id, amount_paise, reason, note)
    values (v_payment, p_booking_id, v_refund,
            case when p_by_driver then 'driver_cancellation' else 'passenger_cancellation' end::public.refund_reason,
            p_reason)
    returning id into v_refund_id;
  end if;
  return query select v_refund_id, v_refund;
end;
$$;

-- The passenger cancels a paid booking.
create function public.booking_cancel(p_booking_id uuid, p_user_id uuid)
returns table (refund_id uuid, refund_paise integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_status public.booking_status;
  v_trip_id uuid;
begin
  select l.trip_id into v_trip_id
  from public.bookings b join public.booking_legs l on l.booking_id = b.id
  where b.id = p_booking_id and b.passenger_id = p_user_id
  limit 1;
  if v_trip_id is null then
    raise exception 'This booking is not one of yours.' using errcode = 'RT001';
  end if;
  perform 1 from public.trip_seats ts where ts.trip_id = v_trip_id order by ts.seat_no for update;
  select b.status into v_status from public.bookings b where b.id = p_booking_id for update;

  if v_status = 'pending_payment' then
    raise exception 'These seats are not paid for yet. Let them go instead.' using errcode = 'RT001';
  end if;
  if v_status <> 'confirmed' then
    raise exception 'Only a confirmed booking can be cancelled.' using errcode = 'RT001';
  end if;
  if exists (select 1 from public.trips t where t.id = v_trip_id and t.status not in ('scheduled', 'booking_closed')) then
    raise exception 'This trip has already started or ended.' using errcode = 'RT001';
  end if;

  return query select * from private.cancel_booking_seats(p_booking_id, 'passenger', 'Cancelled by the passenger', false);
end;
$$;

-- The driver cancels a trip that has not started: every passenger gets a full
-- refund (rule 8), and holds are let go.
create function public.trip_cancel(p_trip_id uuid, p_user_id uuid, p_reason text)
returns table (booking_id uuid, refund_id uuid, refund_paise integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_trip public.trips;
  v_booking uuid;
  v_reason text := nullif(btrim(p_reason), '');
begin
  select * into v_trip from public.trips t where t.id = p_trip_id and t.driver_id = p_user_id for update;
  if not found then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;
  if v_trip.status not in ('draft', 'scheduled', 'booking_closed') then
    raise exception 'A trip that has started, ended or been cancelled cannot be cancelled.' using errcode = 'RT001';
  end if;
  if v_reason is null or char_length(v_reason) < 5 then
    raise exception 'Tell passengers why the trip is cancelled (at least 5 characters).' using errcode = 'RT001';
  end if;

  perform 1 from public.trip_seats ts where ts.trip_id = p_trip_id order by ts.seat_no for update;

  -- Holds waiting for payment are let go; their open orders can no longer confirm a seat.
  for v_booking in
    select distinct b.id from public.bookings b join public.booking_legs l on l.booking_id = b.id
    where l.trip_id = p_trip_id and b.status = 'pending_payment'
  loop
    perform private.release_booking(v_booking, 'expired');
  end loop;

  update public.trips set status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason where id = p_trip_id;

  for v_booking in
    select distinct b.id from public.bookings b join public.booking_legs l on l.booking_id = b.id
    where l.trip_id = p_trip_id and b.status = 'confirmed'
    order by b.id
  loop
    return query
    select v_booking, c.refund_id, c.refund_paise
    from private.cancel_booking_seats(v_booking, 'driver', v_reason, true) c;
  end loop;
end;
$$;

-- What the provider said about a refund.
create function public.refund_record(p_refund_id uuid, p_provider_refund_id text, p_status public.refund_status, p_note text default null)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.refunds
  set provider_refund_id = coalesce(p_provider_refund_id, provider_refund_id),
      status = p_status,
      processed_at = case when p_status = 'processed' then now() else processed_at end,
      note = coalesce(p_note, note)
  where id = p_refund_id;
$$;

-- What a refund is for, so the Edge Function can send it to the provider.
create function public.refund_target(p_refund_id uuid)
returns table (provider_payment_id text, amount_paise integer, status public.refund_status)
language sql
stable
security definer
set search_path = ''
as $$
  select pay.provider_payment_id, r.amount_paise, r.status
  from public.refunds r join public.payments pay on pay.id = r.payment_id
  where r.id = p_refund_id;
$$;

-- Webhook deliveries, recorded once each (the table exists since Phase 1).
create function public.payment_event_record(p_event_id text, p_event_type text, p_payload jsonb)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into public.payment_events (event_id, event_type, payload) values (p_event_id, p_event_type, p_payload);
  return true;
exception when unique_violation then
  return false;
end;
$$;

-- The provider's refund id, to settle a webhook about it.
create function public.refund_by_provider_id(p_provider_refund_id text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id from public.refunds r where r.provider_refund_id = p_provider_refund_id;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.payment_prepare(uuid, uuid)',
    'public.payment_record_order(uuid, text, integer)',
    'public.payment_confirm(text, text, integer, text, jsonb)',
    'public.payment_failed(text, text, jsonb)',
    'public.booking_cancel(uuid, uuid)',
    'public.trip_cancel(uuid, uuid, text)',
    'public.refund_record(uuid, text, public.refund_status, text)',
    'public.refund_target(uuid)',
    'public.payment_event_record(text, text, jsonb)',
    'public.refund_by_provider_id(text)'
  ]
  loop
    -- Server only: the Edge Functions call these with the service role.
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

revoke execute on function public.cancellation_quote(uuid) from public, anon, authenticated;
grant execute on function public.cancellation_quote(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Lapsed holds are tidied every minute (D64), where pg_cron is available
-- (Supabase has it; the throwaway test database does not).
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('routo-release-expired-holds', '* * * * *', 'select private.release_expired_holds()');
  end if;
end;
$$;
