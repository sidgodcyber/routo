-- Routo: phase 4, search, seat map and seat holds.
--
-- * Passengers read trips through three functions: search_trips(),
--   trip_listing() and trip_seat_map(). Drivers' and vehicles' own rows,
--   registration numbers included, are no longer public (D33, D63).
-- * hold_seats() is the only way a passenger takes a seat. It locks the trip's
--   seats in a fixed order, holds every requested seat or none, and the hold
--   lapses after platform_settings.seat_hold_minutes (rule 5, D17, D64).
-- * "Women passengers only next to me" is checked against the seats beside
--   each other in the vehicle's layout (D28, D65).
--
-- Messages raised with SQLSTATE RT001 are shown to passengers as they are (D56).

-- ---------------------------------------------------------------------------
-- Who can read drivers and vehicles (D33)
-- ---------------------------------------------------------------------------

-- Search shows a vehicle's model, colour, seat layout and air conditioning,
-- and the driver's display name and rating, through the functions below. The
-- rows themselves, with registration numbers and review notes, are readable
-- only by their driver and by admins.
drop policy "vehicles: anyone reads approved" on public.vehicles;
drop policy "drivers: anyone reads approved" on public.drivers;
revoke select on public.drivers, public.vehicles from anon;

-- Which booking holds a seat is nobody else's business: the column is hidden
-- from app clients. Everything else about a seat stays visible with its trip.
revoke select on public.trip_seats from anon, authenticated;
grant select (id, trip_id, seat_no, seat_code, seat_class, row_no, col_no, price_paise, status, held_until, women_only, updated_at)
  on public.trip_seats to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Seats next to each other (D65)
-- ---------------------------------------------------------------------------

-- Seat codes alone cannot say this: 2A and 2C of a captain-seat SUV have an
-- aisle between them, while 3A and 3C of a bench SUV sit side by side.
-- No direct key to seat_layouts: the two seat keys already imply it, and a
-- third would make the API see this table as a second path between layouts
-- and their seats.
create table public.seat_layout_neighbours (
  layout_id uuid not null,
  seat_a text not null,
  seat_b text not null,
  primary key (layout_id, seat_a, seat_b),
  constraint seat_layout_neighbours_ordered check (seat_a < seat_b),
  constraint seat_layout_neighbours_a_fkey
    foreign key (layout_id, seat_a) references public.seat_layout_seats (layout_id, seat_code) on delete cascade,
  constraint seat_layout_neighbours_b_fkey
    foreign key (layout_id, seat_b) references public.seat_layout_seats (layout_id, seat_code) on delete cascade
);

alter table public.seat_layout_neighbours enable row level security;
revoke all on public.seat_layout_neighbours from anon, authenticated;
grant select on public.seat_layout_neighbours to anon, authenticated;
grant insert, delete on public.seat_layout_neighbours to authenticated;

create policy "seat_layout_neighbours: anyone reads" on public.seat_layout_neighbours
  for select to anon, authenticated
  using (true);
create policy "seat_layout_neighbours: admin inserts" on public.seat_layout_neighbours
  for insert to authenticated
  with check ((select private.is_admin()));
create policy "seat_layout_neighbours: admin deletes" on public.seat_layout_neighbours
  for delete to authenticated
  using ((select private.is_admin()));

-- The front seat's only neighbour is the driver, who is not a passenger.
insert into public.seat_layout_neighbours (layout_id, seat_a, seat_b)
select l.id, n.seat_a, n.seat_b
from public.seat_layouts l
join (
  values
    ('sedan_4', '2A', '2B'),
    ('sedan_4', '2B', '2C'),
    ('suv_6_bench', '2A', '2B'),
    ('suv_6_bench', '2B', '2C'),
    ('suv_6_bench', '3A', '3C'),
    ('suv_6_captain', '3A', '3B'),
    ('suv_6_captain', '3B', '3C')
) as n (layout_code, seat_a, seat_b) on n.layout_code = l.code;

-- ---------------------------------------------------------------------------
-- Money: the database's copy of splitPrice() in packages/shared/src/fare.ts
-- ---------------------------------------------------------------------------

-- price = fare + GST, with GST backed out of the listed price and rounded to
-- the nearest paisa, halves up (D2); commission is on the fare (D3). A test
-- compares this with the shared TypeScript for many prices.
create function private.split_price(p_price integer, p_gst_bps integer, p_commission_bps integer)
returns table (fare_paise integer, gst_paise integer, commission_paise integer)
language sql
immutable
set search_path = ''
as $$
  with f as (
    select ((2 * p_price::bigint * 10000 + (10000 + p_gst_bps)) / (2 * (10000 + p_gst_bps)::bigint))::integer as fare
  )
  select f.fare, p_price - f.fare, ((2 * f.fare::bigint * p_commission_bps + 10000) / 20000)::integer
  from f;
$$;

-- ---------------------------------------------------------------------------
-- Who is in which seat right now
-- ---------------------------------------------------------------------------

-- Seats taken on a trip: by a paid booking, or by a hold that has not lapsed.
-- A lapsed hold frees its seats at once, even before release_expired_holds()
-- has tidied it up.
create function private.trip_occupants(p_trip_id uuid)
returns table (
  trip_seat_id uuid,
  seat_code text,
  booking_id uuid,
  passenger_id uuid,
  passenger_gender public.gender,
  women_only_adjacent boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select bs.trip_seat_id, ts.seat_code, b.id, b.passenger_id, bs.passenger_gender, bs.women_only_adjacent
  from public.booking_seats bs
  join public.booking_legs l on l.id = bs.booking_leg_id
  join public.bookings b on b.id = l.booking_id
  join public.trip_seats ts on ts.id = bs.trip_seat_id
  where bs.trip_id = p_trip_id
    and bs.status = 'active'
    and (
      b.status in ('confirmed', 'completed')
      or (b.status = 'pending_payment' and b.hold_expires_at > now())
    );
$$;

-- Pairs of seat codes beside each other in the trip's vehicle, both ways round.
create function private.trip_neighbours(p_trip_id uuid)
returns table (seat_code text, neighbour_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select n.seat_a, n.seat_b
  from public.trips t
  join public.vehicles v on v.id = t.vehicle_id
  join public.seat_layout_neighbours n on n.layout_id = v.layout_id
  where t.id = p_trip_id
  union all
  select n.seat_b, n.seat_a
  from public.trips t
  join public.vehicles v on v.id = t.vehicle_id
  join public.seat_layout_neighbours n on n.layout_id = v.layout_id
  where t.id = p_trip_id;
$$;

-- ---------------------------------------------------------------------------
-- Releasing holds
-- ---------------------------------------------------------------------------

-- Frees the seats of one booking that was never paid for.
create function private.release_booking(
  p_booking_id uuid,
  p_status public.booking_status,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.booking_seats bs
  set status = 'released'
  from public.booking_legs l
  where l.id = bs.booking_leg_id
    and l.booking_id = p_booking_id
    and bs.status = 'active';

  update public.trip_seats
  set status = 'available', booking_id = null, held_until = null
  where booking_id = p_booking_id
    and status = 'held';

  update public.bookings
  set status = p_status,
      cancelled_at = case when p_status = 'cancelled' then now() end,
      cancelled_by = case when p_status = 'cancelled' then 'passenger'::public.cancel_actor end,
      cancel_reason = case when p_status = 'cancelled' then p_reason end
  where id = p_booking_id
    and status = 'pending_payment';
end;
$$;

-- Marks lapsed holds as expired and frees their seats: on one trip, or
-- everywhere when no trip is given (for a scheduled job, Phase 5).
create function private.release_expired_holds(p_trip_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
  v_count integer := 0;
begin
  for v_booking in
    select b.id
    from public.bookings b
    where b.status = 'pending_payment'
      and b.hold_expires_at <= now()
      and (
        p_trip_id is null
        or exists (select 1 from public.booking_legs l where l.booking_id = b.id and l.trip_id = p_trip_id)
      )
    order by b.id
  loop
    perform private.release_booking(v_booking, 'expired');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Search
-- ---------------------------------------------------------------------------

create function public.search_trips(
  p_from_hub_ids uuid[],
  p_to_hub_ids uuid[],
  p_date date,
  p_passengers integer default 1
)
returns table (
  trip_id uuid,
  pickup_stop_id uuid,
  pickup_hub_name text,
  pickup_at timestamptz,
  drop_stop_id uuid,
  drop_hub_name text,
  drop_at timestamptz,
  booking_closes_at timestamptz,
  seats_left integer,
  min_price_paise integer,
  max_price_paise integer,
  is_return_deal boolean,
  compare_at_fare_paise integer,
  vehicle_make text,
  vehicle_model text,
  vehicle_color text,
  has_ac boolean,
  layout_code text,
  driver_name text,
  driver_rating numeric,
  driver_rating_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_passengers is null or p_passengers not between 1 and 6 then
    raise exception 'Choose between 1 and 6 passengers.' using errcode = 'RT001';
  end if;
  if cardinality(p_from_hub_ids) is null or cardinality(p_to_hub_ids) is null or p_date is null then
    raise exception 'Choose where from, where to and the day.' using errcode = 'RT001';
  end if;

  return query
  with pick as (
    -- The earliest matching pickup of each trip on that day, in Indian time.
    select distinct on (s.trip_id) s.trip_id, s.id, s.scheduled_at, h.name
    from public.trip_stops s
    join public.hubs h on h.id = s.hub_id
    where s.kind = 'pickup'
      and s.hub_id = any (p_from_hub_ids)
      and (s.scheduled_at at time zone 'Asia/Kolkata')::date = p_date
    order by s.trip_id, s.scheduled_at
  ),
  dropoff as (
    -- The first matching drop after that pickup.
    select distinct on (s.trip_id) s.trip_id, s.id, s.scheduled_at, h.name
    from public.trip_stops s
    join public.hubs h on h.id = s.hub_id
    join pick p on p.trip_id = s.trip_id
    where s.kind = 'drop'
      and s.hub_id = any (p_to_hub_ids)
      and s.scheduled_at > p.scheduled_at
    order by s.trip_id, s.scheduled_at
  ),
  taken as (
    -- The same rule as private.trip_occupants(), for every candidate trip at once.
    select bs.trip_seat_id
    from public.booking_seats bs
    join pick p on p.trip_id = bs.trip_id
    join public.booking_legs bl on bl.id = bs.booking_leg_id
    join public.bookings b on b.id = bl.booking_id
    where bs.status = 'active'
      and (
        b.status in ('confirmed', 'completed')
        or (b.status = 'pending_payment' and b.hold_expires_at > now())
      )
  ),
  free as (
    select ts.trip_id, count(*)::integer as seats, min(ts.price_paise) as min_price, max(ts.price_paise) as max_price
    from public.trip_seats ts
    join pick p on p.trip_id = ts.trip_id
    where ts.status <> 'blocked'
      and ts.id not in (select trip_seat_id from taken)
    group by ts.trip_id
  )
  select
    t.id, p.id, p.name, p.scheduled_at, d.id, d.name, d.scheduled_at, t.booking_closes_at,
    f.seats, f.min_price, f.max_price, t.is_return_deal, t.compare_at_fare_paise,
    v.make, v.model, v.color, v.has_ac, l.code,
    dr.display_name, dr.rating_avg, dr.rating_count
  from public.trips t
  join pick p on p.trip_id = t.id
  join dropoff d on d.trip_id = t.id
  join free f on f.trip_id = t.id
  join public.vehicles v on v.id = t.vehicle_id
  join public.seat_layouts l on l.id = v.layout_id
  join public.drivers dr on dr.user_id = t.driver_id
  where t.status = 'scheduled'
    and t.booking_mode = 'seat'
    and t.booking_closes_at > now()
    and t.driver_id is distinct from (select auth.uid())
    and f.seats >= p_passengers
  order by p.scheduled_at, f.min_price;
end;
$$;

-- One published trip as a passenger sees it. The registration number is
-- shown only to someone with a paid booking on the trip (D33).
create function public.trip_listing(p_trip_id uuid)
returns table (
  trip_id uuid,
  status public.trip_status,
  departure_at timestamptz,
  booking_closes_at timestamptz,
  is_return_deal boolean,
  compare_at_fare_paise integer,
  notes text,
  vehicle_make text,
  vehicle_model text,
  vehicle_color text,
  has_ac boolean,
  layout_code text,
  registration_number text,
  driver_name text,
  driver_rating numeric,
  driver_rating_count integer,
  origin_city text,
  dest_city text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id, t.status, t.departure_at, t.booking_closes_at, t.is_return_deal, t.compare_at_fare_paise, t.notes,
    v.make, v.model, v.color, v.has_ac, l.code,
    case
      when exists (
        select 1
        from public.booking_legs bl
        join public.bookings b on b.id = bl.booking_id
        where bl.trip_id = t.id
          and b.passenger_id = (select auth.uid())
          and b.status in ('confirmed', 'completed')
      ) then v.registration_number
    end,
    dr.display_name, dr.rating_avg, dr.rating_count,
    oc.name, dc.name
  from public.trips t
  join public.vehicles v on v.id = t.vehicle_id
  join public.seat_layouts l on l.id = v.layout_id
  join public.drivers dr on dr.user_id = t.driver_id
  join public.routes r on r.id = t.route_id
  join public.cities oc on oc.id = r.origin_city_id
  join public.cities dc on dc.id = r.dest_city_id
  where t.id = p_trip_id
    and t.status <> 'draft';
$$;

-- The seat map: each seat's price and whether it can be chosen. "yours" is a
-- seat in the caller's own current hold or booking; "women_only" marks a
-- seat beside a woman who asked for women-only neighbours (D65).
create function public.trip_seat_map(p_trip_id uuid)
returns table (
  seat_id uuid,
  seat_no smallint,
  seat_code text,
  seat_class public.seat_class,
  row_no smallint,
  col_no smallint,
  price_paise integer,
  state text,
  women_only boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with occ as (select * from private.trip_occupants(p_trip_id)),
  nb as (select * from private.trip_neighbours(p_trip_id))
  select
    ts.id, ts.seat_no, ts.seat_code, ts.seat_class, ts.row_no, ts.col_no, ts.price_paise,
    case
      when exists (select 1 from occ o where o.trip_seat_id = ts.id and o.passenger_id = (select auth.uid())) then 'yours'
      when exists (select 1 from occ o where o.trip_seat_id = ts.id) then 'taken'
      when ts.status = 'blocked' then 'blocked'
      else 'available'
    end,
    exists (
      select 1
      from nb
      join occ o on o.seat_code = nb.neighbour_code and o.women_only_adjacent
      where nb.seat_code = ts.seat_code
    )
  from public.trip_seats ts
  join public.trips t on t.id = ts.trip_id
  where ts.trip_id = p_trip_id
    and t.status <> 'draft'
  order by ts.seat_no;
$$;

-- ---------------------------------------------------------------------------
-- Holding seats (rule 5)
-- ---------------------------------------------------------------------------

-- The passengers of a hold request, each with their seat on this trip (seat
-- columns are null for a seat that is not on the trip).
create function private.hold_request(p_passengers jsonb, p_trip_id uuid)
returns table (
  seat_id uuid,
  name text,
  gender public.gender,
  women_only_adjacent boolean,
  seat_no smallint,
  seat_code text,
  price_paise integer
)
language sql
stable
set search_path = ''
as $$
  select x.seat_id, btrim(x.name), x.gender, coalesce(x.women_only_adjacent, false),
         ts.seat_no, ts.seat_code, ts.price_paise
  from jsonb_to_recordset(p_passengers) as x (seat_id uuid, name text, gender public.gender, women_only_adjacent boolean)
  left join public.trip_seats ts on ts.id = x.seat_id and ts.trip_id = p_trip_id;
$$;

-- p_passengers: one object per seat,
--   {"seat_id": uuid, "name": text, "gender": gender, "women_only_adjacent": boolean}
-- Returns the new booking, which waits for payment until hold_expires_at.
create function public.hold_seats(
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

-- The passenger lets their seats go before paying.
create function public.release_hold(p_booking_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_trip_id uuid;
  v_status public.booking_status;
begin
  select l.trip_id, b.status into v_trip_id, v_status
  from public.bookings b
  join public.booking_legs l on l.booking_id = b.id
  where b.id = p_booking_id
    and b.passenger_id = (select auth.uid());

  if not found then
    raise exception 'This booking is not one of yours.' using errcode = 'RT001';
  end if;
  if v_status <> 'pending_payment' then
    return;
  end if;

  perform 1 from public.trip_seats ts where ts.trip_id = v_trip_id order by ts.seat_no for update;
  perform private.release_booking(p_booking_id, 'cancelled', 'Released before payment');
end;
$$;

revoke execute on function public.search_trips(uuid[], uuid[], date, integer) from public, anon, authenticated;
revoke execute on function public.trip_listing(uuid) from public, anon, authenticated;
revoke execute on function public.trip_seat_map(uuid) from public, anon, authenticated;
revoke execute on function public.hold_seats(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.release_hold(uuid) from public, anon, authenticated;

-- Anyone may look; only a signed-in passenger may hold.
grant execute on function public.search_trips(uuid[], uuid[], date, integer) to anon, authenticated;
grant execute on function public.trip_listing(uuid) to anon, authenticated;
grant execute on function public.trip_seat_map(uuid) to anon, authenticated;
grant execute on function public.hold_seats(uuid, uuid, uuid, jsonb) to authenticated;
grant execute on function public.release_hold(uuid) to authenticated;
