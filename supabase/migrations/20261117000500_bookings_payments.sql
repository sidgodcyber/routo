-- Routo: bookings, payments and refunds.
-- A booking is one or more legs; each leg is a ride on one trip between two of
-- its hubs. The MVP always writes exactly one leg; connected trips add more
-- later without a schema change.
-- Rule 5: one seat, one active booking.
-- Rule 10: fare, GST and commission are separate fields at every level.
--
-- Money identity used throughout (per seat, per leg, per booking):
--   total  = what the passenger paid (the listed price, GST included)
--   total  = fare + gst
--   driver_net = fare - commission

create type public.booking_status as enum (
  'pending_payment', 'confirmed', 'completed', 'cancelled', 'expired'
);
create type public.cancel_actor as enum ('passenger', 'driver', 'admin', 'system');

-- Short human-readable reference, e.g. RT7K3M9Q. No 0/O/1/I to avoid misreads.
create function private.new_booking_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'RT' || string_agg(
    substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), ''
  )
  from generate_series(1, 6);
$$;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default private.new_booking_code(),
  passenger_id uuid not null references public.profiles (id) on delete restrict,
  contact_phone text,
  status public.booking_status not null default 'pending_payment',

  total_paise integer not null,
  fare_paise integer not null,
  gst_paise integer not null,
  commission_paise integer not null,
  driver_net_paise integer not null,
  -- The rates in force when the booking was made.
  gst_rate_bps integer not null,
  commission_bps integer not null,

  cancellation_fee_paise integer not null default 0,
  refund_paise integer not null default 0,

  hold_expires_at timestamptz,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by public.cancel_actor,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint bookings_amounts_non_negative check (
    total_paise > 0 and fare_paise > 0 and gst_paise >= 0
    and commission_paise >= 0 and driver_net_paise >= 0
    and cancellation_fee_paise >= 0 and refund_paise >= 0
  ),
  constraint bookings_total_is_fare_plus_gst check (total_paise = fare_paise + gst_paise),
  constraint bookings_net_is_fare_minus_commission check (driver_net_paise = fare_paise - commission_paise),
  -- Rule 9 again, on the snapshot: no booking can record more than 20% commission.
  constraint bookings_commission_max_20pct check (commission_bps between 0 and 2000),
  constraint bookings_gst_rate_range check (gst_rate_bps between 0 and 2800),
  constraint bookings_refund_within_total check (refund_paise + cancellation_fee_paise <= total_paise),
  constraint bookings_pending_has_hold check (status <> 'pending_payment' or hold_expires_at is not null),
  constraint bookings_cancelled_has_actor check (status <> 'cancelled' or cancelled_by is not null)
);

create index bookings_passenger_idx on public.bookings (passenger_id, created_at desc);
create index bookings_pending_expiry_idx on public.bookings (hold_expires_at) where status = 'pending_payment';

create trigger bookings_set_updated_at
  before update on public.bookings
  for each row execute function private.set_updated_at();

alter table public.trip_seats
  add constraint trip_seats_booking_fkey
  foreign key (booking_id) references public.bookings (id) on delete restrict;

create index trip_seats_booking_idx on public.trip_seats (booking_id) where booking_id is not null;

create table public.booking_legs (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  seq smallint not null default 1 check (seq > 0),
  trip_id uuid not null references public.trips (id) on delete restrict,
  pickup_stop_id uuid not null,
  drop_stop_id uuid not null,

  total_paise integer not null,
  fare_paise integer not null,
  gst_paise integer not null,
  commission_paise integer not null,
  driver_net_paise integer not null,
  created_at timestamptz not null default now(),

  constraint booking_legs_order_key unique (booking_id, seq),
  constraint booking_legs_id_trip_key unique (id, trip_id),
  -- Rule 3: both ends of the ride are stops of this very trip.
  constraint booking_legs_pickup_fkey
    foreign key (pickup_stop_id, trip_id) references public.trip_stops (id, trip_id) on delete restrict,
  constraint booking_legs_drop_fkey
    foreign key (drop_stop_id, trip_id) references public.trip_stops (id, trip_id) on delete restrict,
  constraint booking_legs_amounts_non_negative check (
    total_paise > 0 and fare_paise > 0 and gst_paise >= 0
    and commission_paise >= 0 and driver_net_paise >= 0
  ),
  constraint booking_legs_total_is_fare_plus_gst check (total_paise = fare_paise + gst_paise),
  constraint booking_legs_net_is_fare_minus_commission check (driver_net_paise = fare_paise - commission_paise)
);

create index booking_legs_trip_idx on public.booking_legs (trip_id);

create function private.booking_legs_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.trip_stops s
    where s.id = new.pickup_stop_id and s.kind = 'pickup'
  ) then
    raise exception 'The pickup point must be one of the trip''s pickup hubs'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1 from public.trip_stops s
    where s.id = new.drop_stop_id and s.kind = 'drop'
  ) then
    raise exception 'The drop point must be one of the trip''s drop hubs'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger booking_legs_validate
  before insert or update on public.booking_legs
  for each row execute function private.booking_legs_validate();

create type public.booking_seat_status as enum (
  'active',    -- held or confirmed: the seat is taken by this booking
  'cancelled', -- cancelled after confirmation
  'released'   -- the hold expired or the payment failed
);

-- One row per passenger per seat: this is what the manifest is built from (rule 4).
create table public.booking_seats (
  id uuid primary key default gen_random_uuid(),
  booking_leg_id uuid not null,
  trip_id uuid not null,
  trip_seat_id uuid not null,
  passenger_name text not null check (char_length(btrim(passenger_name)) between 2 and 80),
  passenger_gender public.gender not null,
  passenger_age smallint check (passenger_age between 0 and 120),
  -- Safety: "women passengers only next to me".
  women_only_adjacent boolean not null default false,

  price_paise integer not null,
  fare_paise integer not null,
  gst_paise integer not null,
  commission_paise integer not null,

  status public.booking_seat_status not null default 'active',
  cancellation_fee_paise integer not null default 0,
  refund_paise integer not null default 0,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),

  constraint booking_seats_leg_fkey
    foreign key (booking_leg_id, trip_id) references public.booking_legs (id, trip_id) on delete cascade,
  -- The seat belongs to the same trip as the leg.
  constraint booking_seats_seat_fkey
    foreign key (trip_seat_id, trip_id) references public.trip_seats (id, trip_id) on delete restrict,
  constraint booking_seats_amounts_non_negative check (
    price_paise > 0 and fare_paise > 0 and gst_paise >= 0
    and cancellation_fee_paise >= 0 and refund_paise >= 0
  ),
  constraint booking_seats_price_is_fare_plus_gst check (price_paise = fare_paise + gst_paise),
  constraint booking_seats_commission_within_fare check (commission_paise between 0 and fare_paise),
  constraint booking_seats_refund_within_price check (refund_paise + cancellation_fee_paise <= price_paise),
  constraint booking_seats_women_pref_is_for_women
    check (not women_only_adjacent or passenger_gender = 'female')
);

-- Rule 5, second barrier: even if the hold logic had a bug, the database
-- refuses a second active booking for the same seat.
create unique index booking_seats_one_active_per_seat
  on public.booking_seats (trip_seat_id)
  where status = 'active';

create index booking_seats_leg_idx on public.booking_seats (booking_leg_id);
create index booking_seats_trip_idx on public.booking_seats (trip_id);

-- ---------------------------------------------------------------------------
-- Payments (Razorpay). Written only by server code.
-- ---------------------------------------------------------------------------

create type public.payment_status as enum ('created', 'authorized', 'captured', 'failed');

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete restrict,
  provider text not null default 'razorpay',
  provider_order_id text not null,
  provider_payment_id text,
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  status public.payment_status not null default 'created',
  method text,
  captured_at timestamptz,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_order_key unique (provider, provider_order_id),
  constraint payments_payment_key unique (provider, provider_payment_id),
  constraint payments_captured_has_id
    check (status <> 'captured' or (provider_payment_id is not null and captured_at is not null))
);

create index payments_booking_idx on public.payments (booking_id);

create trigger payments_set_updated_at
  before update on public.payments
  for each row execute function private.set_updated_at();

create type public.refund_reason as enum (
  'passenger_cancellation',
  'driver_cancellation',
  'paid_after_hold_expired',
  'admin_decision'
);
create type public.refund_status as enum ('pending', 'processed', 'failed');

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  booking_id uuid not null references public.bookings (id) on delete restrict,
  amount_paise integer not null check (amount_paise > 0),
  reason public.refund_reason not null,
  note text,
  provider_refund_id text unique,
  status public.refund_status not null default 'pending',
  initiated_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

create index refunds_booking_idx on public.refunds (booking_id);

-- Every webhook delivery, keyed on the provider's event id so a replay is a no-op.
create table public.payment_events (
  id bigint generated always as identity primary key,
  provider text not null default 'razorpay',
  event_id text not null,
  event_type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text,
  constraint payment_events_event_key unique (provider, event_id)
);
