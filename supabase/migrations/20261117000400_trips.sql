-- Routo: trips, their hub stops and their seats.
-- Rule 1: a trip can never have more than 6 bookable seats.
-- Rule 2: a vehicle with more than 6 passenger seats is sold whole, never by seat.
-- Rule 3: stops are hubs attached to the trip's route.
-- Rule 6: each seat carries its own price (base price plus an adjustment).
-- Rule 7: a return deal always stores the fare it is compared with.

create type public.booking_mode as enum ('seat', 'whole_vehicle');
create type public.trip_status as enum (
  'draft', 'scheduled', 'booking_closed', 'in_progress', 'completed', 'cancelled'
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers (user_id) on delete restrict,
  vehicle_id uuid not null,
  route_id uuid not null references public.routes (id) on delete restrict,
  booking_mode public.booking_mode not null default 'seat',
  departure_at timestamptz not null,
  -- Rule 4: set by trigger to departure minus the platform's booking cutoff.
  booking_closes_at timestamptz not null,
  est_arrival_at timestamptz,
  -- The price a passenger pays for a standard seat, GST included.
  base_seat_price_paise integer,
  whole_vehicle_price_paise integer,
  is_return_deal boolean not null default false,
  -- Copied from the route's reference fare by trigger; never typed by the driver.
  compare_at_fare_paise integer,
  status public.trip_status not null default 'draft',
  started_at timestamptz,
  ended_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- The vehicle must belong to the trip's driver.
  constraint trips_vehicle_fkey
    foreign key (vehicle_id, driver_id) references public.vehicles (id, driver_id) on delete restrict,
  -- Lets trip_stops prove the stop's route is the trip's route.
  constraint trips_id_route_key unique (id, route_id),
  constraint trips_closes_before_departure check (booking_closes_at <= departure_at),
  constraint trips_arrival_after_departure check (est_arrival_at is null or est_arrival_at > departure_at),
  constraint trips_price_matches_mode check (
    (booking_mode = 'seat'
      and base_seat_price_paise is not null and base_seat_price_paise > 0
      and whole_vehicle_price_paise is null)
    or
    (booking_mode = 'whole_vehicle'
      and whole_vehicle_price_paise is not null and whole_vehicle_price_paise > 0
      and base_seat_price_paise is null)
  ),
  constraint trips_return_deal_has_comparison check (
    (is_return_deal
      and booking_mode = 'seat'
      and compare_at_fare_paise is not null
      and base_seat_price_paise is not null
      and base_seat_price_paise < compare_at_fare_paise)
    or
    (not is_return_deal and compare_at_fare_paise is null)
  )
);

create index trips_search_idx on public.trips (route_id, departure_at) where status = 'scheduled';
create index trips_driver_idx on public.trips (driver_id, departure_at);

create trigger trips_set_updated_at
  before update on public.trips
  for each row execute function private.set_updated_at();

create table public.trip_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  -- Filled from the trip by trigger; present so the foreign keys below can do their job.
  route_id uuid not null,
  hub_id uuid not null,
  kind public.stop_kind not null,
  seq smallint not null check (seq > 0),
  scheduled_at timestamptz not null,
  created_at timestamptz not null default now(),

  constraint trip_stops_trip_fkey
    foreign key (trip_id, route_id) references public.trips (id, route_id) on delete cascade,
  -- Rule 3: the hub must be attached to this route, in this role, by an admin.
  constraint trip_stops_route_hub_fkey
    foreign key (route_id, hub_id, kind) references public.route_hubs (route_id, hub_id, kind) on delete restrict,
  constraint trip_stops_one_per_hub unique (trip_id, hub_id),
  constraint trip_stops_order_key unique (trip_id, kind, seq),
  constraint trip_stops_id_trip_key unique (id, trip_id)
);

create type public.seat_status as enum ('available', 'held', 'booked', 'blocked');

create table public.trip_seats (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  seat_no smallint not null,
  seat_code text not null,
  seat_class public.seat_class not null,
  row_no smallint not null,
  col_no smallint not null,
  -- What the passenger pays for this seat, GST included.
  price_paise integer not null check (price_paise > 0),
  status public.seat_status not null default 'available',
  -- The booking holding or owning the seat. The foreign key is added with the bookings table.
  booking_id uuid,
  held_until timestamptz,
  -- Set on seats next to a woman who asked for women-only neighbours.
  women_only boolean not null default false,
  updated_at timestamptz not null default now(),

  -- Rule 1: seat numbers stop at 6 and are unique per trip, so a seventh
  -- bookable seat cannot exist, whatever the application does.
  constraint trip_seats_max_six check (seat_no between 1 and 6),
  constraint trip_seats_seat_no_key unique (trip_id, seat_no),
  constraint trip_seats_seat_code_key unique (trip_id, seat_code),
  constraint trip_seats_id_trip_key unique (id, trip_id),
  constraint trip_seats_booking_matches_status
    check ((status in ('held', 'booked')) = (booking_id is not null)),
  constraint trip_seats_hold_has_expiry
    check ((status = 'held') = (held_until is not null))
);

create trigger trip_seats_set_updated_at
  before update on public.trip_seats
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Trips: what a driver may change from the app
-- ---------------------------------------------------------------------------

create function private.trips_client_guard()
returns trigger
language plpgsql
as $$
declare
  v_core_changed boolean;
begin
  if not private.is_client() or private.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.started_at := null;
    new.ended_at := null;
    new.cancelled_at := null;
    new.cancel_reason := null;
    return new;
  end if;

  if new.driver_id <> old.driver_id then
    raise exception 'A trip cannot be moved to another driver' using errcode = '42501';
  end if;

  -- Starting, ending and cancelling go through server functions (refunds, selfie check).
  if old.status not in ('draft', 'scheduled') or new.status not in ('draft', 'scheduled') then
    raise exception 'A % trip cannot be changed to % from the app', old.status, new.status
      using errcode = '42501';
  end if;

  v_core_changed :=
    (new.vehicle_id, new.route_id, new.booking_mode, new.departure_at, new.is_return_deal)
      is distinct from
    (old.vehicle_id, old.route_id, old.booking_mode, old.departure_at, old.is_return_deal)
    or new.base_seat_price_paise is distinct from old.base_seat_price_paise
    or new.whole_vehicle_price_paise is distinct from old.whole_vehicle_price_paise
    or (old.status = 'scheduled' and new.status = 'draft');

  if v_core_changed and exists (
    select 1 from public.trip_seats s
    where s.trip_id = old.id and s.status in ('held', 'booked')
  ) then
    raise exception 'This trip has held or booked seats; its route, time, vehicle and prices are locked'
      using errcode = '42501';
  end if;

  new.started_at := old.started_at;
  new.ended_at := old.ended_at;
  new.cancelled_at := old.cancelled_at;
  new.cancel_reason := old.cancel_reason;
  return new;
end;
$$;

create trigger trips_10_client_guard
  before insert or update on public.trips
  for each row execute function private.trips_client_guard();

-- ---------------------------------------------------------------------------
-- Trips: rules that hold for every caller
-- ---------------------------------------------------------------------------

create function private.trips_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_publishing boolean := false;
  v_recheck boolean := false;
  v_kyc public.kyc_status;
  v_vehicle_status public.vehicle_status;
  v_seat_count smallint;
  v_route_active boolean;
  v_reference integer;
  v_cutoff integer;
  v_missing public.kyc_doc_type[];
  v_travel_date date;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'A new trip starts as a draft and is then published'
        using errcode = 'check_violation';
    end if;
    v_recheck := true;
  else
    v_publishing := old.status = 'draft' and new.status = 'scheduled';
    v_recheck := v_publishing
      or (new.driver_id, new.vehicle_id, new.route_id, new.booking_mode, new.is_return_deal)
           is distinct from
         (old.driver_id, old.vehicle_id, old.route_id, old.booking_mode, old.is_return_deal)
      or new.base_seat_price_paise is distinct from old.base_seat_price_paise
      or new.departure_at is distinct from old.departure_at;
  end if;

  -- Rule 4: bookings close a fixed time before departure.
  if tg_op = 'INSERT' or new.departure_at is distinct from old.departure_at then
    select booking_cutoff_minutes into v_cutoff from public.platform_settings;
    new.booking_closes_at := new.departure_at - make_interval(mins => v_cutoff);
  else
    new.booking_closes_at := old.booking_closes_at;
  end if;

  if not v_recheck then
    return new;
  end if;

  -- Safety: only an approved driver with an approved vehicle can list a trip.
  select d.kyc_status into v_kyc from public.drivers d where d.user_id = new.driver_id;
  if v_kyc is distinct from 'approved' then
    raise exception 'Driver KYC is not approved (status: %)', coalesce(v_kyc::text, 'none')
      using errcode = 'check_violation';
  end if;

  select v.status, l.passenger_seat_count
  into v_vehicle_status, v_seat_count
  from public.vehicles v
  join public.seat_layouts l on l.id = v.layout_id
  where v.id = new.vehicle_id
    and v.driver_id = new.driver_id;

  if not found then
    raise exception 'This vehicle is not registered to this driver'
      using errcode = 'foreign_key_violation';
  end if;

  if v_vehicle_status is distinct from 'approved' then
    raise exception 'Vehicle is not approved (status: %)', coalesce(v_vehicle_status::text, 'none')
      using errcode = 'check_violation';
  end if;

  v_travel_date := (new.departure_at at time zone 'Asia/Kolkata')::date;
  v_missing := private.missing_kyc_docs(new.driver_id, new.vehicle_id, v_travel_date);
  if cardinality(v_missing) > 0 then
    raise exception 'Documents missing or expired on the travel date: %', v_missing
      using errcode = 'check_violation';
  end if;

  -- Rule 2: more than 6 passenger seats means whole-vehicle only.
  if v_seat_count > 6 and new.booking_mode <> 'whole_vehicle' then
    raise exception 'A vehicle with % passenger seats can only be booked as a whole vehicle', v_seat_count
      using errcode = 'check_violation';
  end if;

  select r.is_active, r.reference_seat_fare_paise
  into v_route_active, v_reference
  from public.routes r
  where r.id = new.route_id;

  if not coalesce(v_route_active, false) then
    raise exception 'This route is not open for trips' using errcode = 'check_violation';
  end if;

  -- Rule 7: a return deal is only a deal against the route's reference fare.
  if new.is_return_deal then
    if new.booking_mode <> 'seat' then
      raise exception 'Return trip deals are for seat-by-seat trips' using errcode = 'check_violation';
    end if;
    if v_reference is null then
      raise exception 'This route has no reference fare yet, so a trip on it cannot be a return deal'
        using errcode = 'check_violation';
    end if;
    if new.base_seat_price_paise >= v_reference then
      raise exception 'A return deal must be cheaper than the route''s reference fare (% paise)', v_reference
        using errcode = 'check_violation';
    end if;
    new.compare_at_fare_paise := v_reference;
  else
    new.compare_at_fare_paise := null;
  end if;

  if v_publishing then
    if new.booking_closes_at <= now() then
      raise exception 'Bookings for this departure time would already be closed'
        using errcode = 'check_violation';
    end if;

    if not exists (select 1 from public.trip_stops s where s.trip_id = new.id and s.kind = 'pickup')
       or not exists (select 1 from public.trip_stops s where s.trip_id = new.id and s.kind = 'drop') then
      raise exception 'A trip needs at least one pickup hub and one drop hub before it is published'
        using errcode = 'check_violation';
    end if;

    if new.booking_mode = 'seat'
       and (select count(*) from public.trip_seats s where s.trip_id = new.id) <> v_seat_count then
      raise exception 'Trip seats do not match the vehicle''s layout' using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

create trigger trips_20_validate
  before insert or update on public.trips
  for each row execute function private.trips_validate();

-- ---------------------------------------------------------------------------
-- Seats are generated from the vehicle's layout, never inserted by clients.
-- ---------------------------------------------------------------------------

create function private.trips_sync_seats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_regenerate boolean;
begin
  if tg_op = 'INSERT' then
    v_regenerate := true;
  else
    v_regenerate := new.vehicle_id is distinct from old.vehicle_id
      or new.booking_mode is distinct from old.booking_mode;
  end if;

  if v_regenerate then
    if tg_op = 'UPDATE' then
      if exists (
        select 1 from public.trip_seats s
        where s.trip_id = new.id and s.status in ('held', 'booked')
      ) then
        raise exception 'Cannot change the vehicle of a trip with held or booked seats'
          using errcode = 'check_violation';
      end if;
      delete from public.trip_seats where trip_id = new.id;
    end if;

    if new.booking_mode = 'seat' then
      insert into public.trip_seats (trip_id, seat_no, seat_code, seat_class, row_no, col_no, price_paise)
      select new.id, ls.seat_no, ls.seat_code, ls.seat_class, ls.row_no, ls.col_no, new.base_seat_price_paise
      from public.vehicles v
      join public.seat_layout_seats ls on ls.layout_id = v.layout_id
      where v.id = new.vehicle_id;
    end if;

  elsif new.base_seat_price_paise is distinct from old.base_seat_price_paise then
    -- Rule 6: a new base price moves every unsold seat by the same amount, so
    -- the front-seat premium and third-row discount are kept.
    update public.trip_seats
    set price_paise = price_paise + (new.base_seat_price_paise - old.base_seat_price_paise)
    where trip_id = new.id
      and status in ('available', 'blocked');
  end if;

  return new;
end;
$$;

create trigger trips_30_sync_seats
  after insert or update on public.trips
  for each row execute function private.trips_sync_seats();

create function private.trip_seats_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mode public.booking_mode;
  v_vehicle_id uuid;
begin
  select t.booking_mode, t.vehicle_id into v_mode, v_vehicle_id
  from public.trips t
  where t.id = new.trip_id;

  -- Rule 2.
  if v_mode is distinct from 'seat' then
    raise exception 'A whole-vehicle trip has no individually bookable seats'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1
    from public.vehicles v
    join public.seat_layout_seats ls on ls.layout_id = v.layout_id
    where v.id = v_vehicle_id
      and ls.seat_no = new.seat_no
      and ls.seat_code = new.seat_code
  ) then
    raise exception 'Seat % (%) is not part of this vehicle''s layout', new.seat_no, new.seat_code
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger trip_seats_20_validate
  before insert on public.trip_seats
  for each row execute function private.trip_seats_validate();

-- A driver may reprice an unsold seat or block/unblock it. Holding and booking
-- happen only inside server functions (phase 4).
create function private.trip_seats_client_guard()
returns trigger
language plpgsql
as $$
declare
  v_trip_status public.trip_status;
begin
  if not private.is_client() or private.is_admin() then
    return new;
  end if;

  if old.status not in ('available', 'blocked') or new.status not in ('available', 'blocked') then
    raise exception 'Seats are held and booked by the booking system, not edited directly'
      using errcode = '42501';
  end if;

  select t.status into v_trip_status from public.trips t where t.id = old.trip_id;
  if v_trip_status is distinct from 'draft' and v_trip_status is distinct from 'scheduled' then
    raise exception 'Seats can only be edited while the trip is a draft or scheduled'
      using errcode = '42501';
  end if;

  if (new.id, new.trip_id, new.seat_no, new.seat_code, new.seat_class, new.row_no, new.col_no, new.women_only)
     is distinct from
     (old.id, old.trip_id, old.seat_no, old.seat_code, old.seat_class, old.row_no, old.col_no, old.women_only)
     or new.booking_id is distinct from old.booking_id
     or new.held_until is distinct from old.held_until then
    raise exception 'Only a seat''s price and blocked state can be edited' using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger trip_seats_10_client_guard
  before update on public.trip_seats
  for each row execute function private.trip_seats_client_guard();

-- ---------------------------------------------------------------------------
-- Stops
-- ---------------------------------------------------------------------------

create function private.trip_stops_fill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_route_id uuid;
begin
  select t.route_id into v_route_id from public.trips t where t.id = new.trip_id;
  if v_route_id is null then
    raise exception 'Trip % does not exist', new.trip_id using errcode = 'foreign_key_violation';
  end if;
  new.route_id := v_route_id;

  if not exists (select 1 from public.hubs h where h.id = new.hub_id and h.is_active) then
    raise exception 'This hub is not active' using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger trip_stops_10_fill
  before insert or update on public.trip_stops
  for each row execute function private.trip_stops_fill();
