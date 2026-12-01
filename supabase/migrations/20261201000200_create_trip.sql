-- Routo: phase 3, creating trips from Routo Partner (D55).
--
-- create_trip() writes the trip, its stops and its seat prices, and publishes
-- it, in one transaction: a trip is never left half made. It runs as the
-- driver (SECURITY INVOKER), so every row level security policy and every
-- guard trigger still applies; it gives the driver no power they did not
-- already have. The triggers remain the last line of defence. The checks here
-- only exist to say what is wrong in words a driver can act on (SQLSTATE RT001).

create function private.format_rupees(p_paise integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select '₹' || case
    when p_paise % 100 = 0 then (p_paise / 100)::text
    else to_char(p_paise / 100.0, 'FM999999990.00')
  end;
$$;

-- Why this driver cannot list this trip, in words for the driver, or null.
-- Mirrors private.trips_validate(), which still has the final say.
create function private.listing_problem(
  p_driver_id uuid,
  p_vehicle_id uuid,
  p_route_id uuid,
  p_departure_at timestamptz,
  p_base_seat_price_paise integer,
  p_is_return_deal boolean,
  p_publishing boolean
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kyc public.kyc_status;
  v_vehicle_status public.vehicle_status;
  v_seats smallint;
  v_route_active boolean;
  v_reference integer;
  v_cutoff integer;
  v_missing public.kyc_doc_type[];
begin
  select d.kyc_status into v_kyc from public.drivers d where d.user_id = p_driver_id;
  if v_kyc is distinct from 'approved' then
    return 'Your verification is not approved yet, so you cannot list trips.';
  end if;

  select v.status, l.passenger_seat_count into v_vehicle_status, v_seats
  from public.vehicles v
  join public.seat_layouts l on l.id = v.layout_id
  where v.id = p_vehicle_id and v.driver_id = p_driver_id;
  if not found then
    return 'Choose one of your own vehicles.';
  end if;
  if v_vehicle_status <> 'approved' then
    return 'This vehicle is not approved yet.';
  end if;
  if v_seats > 6 then
    return 'Tempo travellers cannot be listed yet. Choose a vehicle with up to 6 passenger seats.';
  end if;

  select r.is_active, r.reference_seat_fare_paise into v_route_active, v_reference
  from public.routes r where r.id = p_route_id;
  if not coalesce(v_route_active, false) then
    return 'This route is not open for trips.';
  end if;

  if p_departure_at <= now() then
    return 'That departure time has already passed.';
  end if;

  if p_publishing then
    select s.booking_cutoff_minutes into v_cutoff from public.platform_settings s;
    if p_departure_at - make_interval(mins => v_cutoff) <= now() then
      return format('Bookings close %s minutes before departure, so choose a later time.', v_cutoff);
    end if;
  end if;

  v_missing := private.missing_kyc_docs(
    p_driver_id, p_vehicle_id, (p_departure_at at time zone 'Asia/Kolkata')::date
  );
  if cardinality(v_missing) > 0 then
    return format(
      'These documents are not valid on the travel date: %s. Upload current ones in Documents.',
      (select string_agg(private.kyc_doc_label(m), ', ') from unnest(v_missing) as m)
    );
  end if;

  if p_is_return_deal then
    if v_reference is null then
      return 'Return deals are not available on this route yet.';
    end if;
    if p_base_seat_price_paise >= v_reference then
      return format('A return deal must be cheaper than the regular fare of %s.', private.format_rupees(v_reference));
    end if;
  end if;

  return null;
end;
$$;

create function public.create_trip(
  p_vehicle_id uuid,
  p_route_id uuid,
  p_departure_at timestamptz,
  p_base_seat_price_paise integer,
  p_pickup_hub_ids uuid[],
  p_drop_hub_ids uuid[],
  p_seat_adjustments jsonb default '{}'::jsonb,
  p_is_return_deal boolean default false,
  p_publish boolean default true,
  p_notes text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_driver uuid := (select auth.uid());
  v_problem text;
  v_trip uuid;
  v_first_offset integer;
  v_wanted integer;
  v_found integer;
  v_bad text[];
begin
  if v_driver is null then
    raise exception 'Sign in to create a trip.' using errcode = '42501';
  end if;

  if coalesce(p_base_seat_price_paise, 0) <= 0 then
    raise exception 'Enter a seat price.' using errcode = 'RT001';
  end if;

  v_problem := private.listing_problem(
    v_driver, p_vehicle_id, p_route_id, p_departure_at, p_base_seat_price_paise, p_is_return_deal, p_publish
  );
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'RT001';
  end if;

  -- Rule 3: stops are hubs an admin attached to this route, in that role.
  if coalesce(cardinality(p_pickup_hub_ids), 0) = 0 or coalesce(cardinality(p_drop_hub_ids), 0) = 0 then
    raise exception 'Choose at least one pickup hub and one drop hub.' using errcode = 'RT001';
  end if;

  v_wanted := (select count(distinct h) from unnest(p_pickup_hub_ids) as h)
            + (select count(distinct h) from unnest(p_drop_hub_ids) as h);
  select count(*), min(rh.offset_minutes) filter (where rh.kind = 'pickup')
  into v_found, v_first_offset
  from public.route_hubs rh
  where rh.route_id = p_route_id
    and ((rh.kind = 'pickup' and rh.hub_id = any (p_pickup_hub_ids))
      or (rh.kind = 'drop' and rh.hub_id = any (p_drop_hub_ids)));
  if v_found <> v_wanted or v_first_offset is null then
    raise exception 'Pickups and drops must be hubs on this route.' using errcode = 'RT001';
  end if;

  -- Rule 6: each seat is the base price plus its own adjustment.
  if jsonb_typeof(coalesce(p_seat_adjustments, '{}'::jsonb)) <> 'object' then
    raise exception 'Seat adjustments must be an object of seat code to paise' using errcode = '22023';
  end if;
  select array_agg(e.key) into v_bad
  from jsonb_each(coalesce(p_seat_adjustments, '{}'::jsonb)) as e
  where jsonb_typeof(e.value) <> 'number' or e.value::numeric <> trunc(e.value::numeric);
  if v_bad is not null then
    raise exception 'Seat adjustments must be whole paise: %', v_bad using errcode = '22023';
  end if;

  insert into public.trips (driver_id, vehicle_id, route_id, booking_mode, departure_at,
                            base_seat_price_paise, is_return_deal, notes)
  values (v_driver, p_vehicle_id, p_route_id, 'seat', p_departure_at,
          p_base_seat_price_paise, p_is_return_deal, nullif(btrim(p_notes), ''))
  returning id into v_trip;

  -- Stop times follow the route's typical offsets, counted from the first
  -- pickup the driver chose. Sequence numbers are renumbered from 1.
  insert into public.trip_stops (trip_id, route_id, hub_id, kind, seq, scheduled_at)
  select v_trip, p_route_id, rh.hub_id, rh.kind,
         row_number() over (partition by rh.kind order by rh.seq),
         p_departure_at + make_interval(mins => rh.offset_minutes - v_first_offset)
  from public.route_hubs rh
  where rh.route_id = p_route_id
    and ((rh.kind = 'pickup' and rh.hub_id = any (p_pickup_hub_ids))
      or (rh.kind = 'drop' and rh.hub_id = any (p_drop_hub_ids)));

  select array_agg(k order by k) into v_bad
  from jsonb_object_keys(coalesce(p_seat_adjustments, '{}'::jsonb)) as k
  where not exists (select 1 from public.trip_seats s where s.trip_id = v_trip and s.seat_code = k);
  if v_bad is not null then
    raise exception 'This vehicle has no seat %.', array_to_string(v_bad, ', ') using errcode = 'RT001';
  end if;

  if exists (
    select 1 from public.trip_seats s
    where s.trip_id = v_trip
      and s.price_paise + coalesce((p_seat_adjustments ->> s.seat_code)::integer, 0) <= 0
  ) then
    raise exception 'Every seat must cost more than ₹0 after its adjustment.' using errcode = 'RT001';
  end if;

  update public.trip_seats s
  set price_paise = s.price_paise + (p_seat_adjustments ->> s.seat_code)::integer
  where s.trip_id = v_trip
    and p_seat_adjustments ? s.seat_code;

  if p_publish then
    update public.trips set status = 'scheduled' where id = v_trip;
  end if;

  return v_trip;
end;
$$;

revoke execute on function public.create_trip(uuid, uuid, timestamptz, integer, uuid[], uuid[], jsonb, boolean, boolean, text)
  from public, anon;
grant execute on function public.create_trip(uuid, uuid, timestamptz, integer, uuid[], uuid[], jsonb, boolean, boolean, text)
  to authenticated;

-- Publishes one of the driver's drafts, saying in words why if it cannot.
create function public.publish_trip(p_trip_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_problem text;
begin
  select * into v_trip from public.trips t
  where t.id = p_trip_id and t.driver_id = (select auth.uid());
  if not found then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;
  if v_trip.status <> 'draft' then
    raise exception 'Only a draft can be published.' using errcode = 'RT001';
  end if;

  v_problem := private.listing_problem(
    v_trip.driver_id, v_trip.vehicle_id, v_trip.route_id, v_trip.departure_at,
    v_trip.base_seat_price_paise, v_trip.is_return_deal, true
  );
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'RT001';
  end if;

  update public.trips set status = 'scheduled' where id = p_trip_id;
end;
$$;

revoke execute on function public.publish_trip(uuid) from public, anon;
grant execute on function public.publish_trip(uuid) to authenticated;
