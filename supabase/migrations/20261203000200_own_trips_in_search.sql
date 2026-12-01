-- Routo: drivers see their own trips in Routo's search (D69).
--
-- Phase 4 hid a driver's own trips from search, which looked like "No rides".
-- They are now listed with is_own_trip, so a driver can see their listing as
-- passengers do; the app labels it "Your trip" and offers no seats.
-- hold_seats() still refuses seats on your own trip.
--
-- The result columns change, so both functions are dropped and created again.

drop function public.search_trips(uuid[], uuid[], date, integer);
drop function public.trip_listing(uuid);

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
  driver_rating_count integer,
  is_own_trip boolean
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
    dr.display_name, dr.rating_avg, dr.rating_count,
    coalesce(t.driver_id = (select auth.uid()), false)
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
  dest_city text,
  is_own_trip boolean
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
    oc.name, dc.name,
    coalesce(t.driver_id = (select auth.uid()), false)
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

revoke execute on function public.search_trips(uuid[], uuid[], date, integer) from public, anon, authenticated;
revoke execute on function public.trip_listing(uuid) from public, anon, authenticated;
grant execute on function public.search_trips(uuid[], uuid[], date, integer) to anon, authenticated;
grant execute on function public.trip_listing(uuid) to anon, authenticated;
