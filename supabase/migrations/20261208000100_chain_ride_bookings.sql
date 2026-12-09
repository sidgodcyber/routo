-- Routo: Chain Ride, booked through the database instead of an Edge Function.
--
-- The first Chain Ride cut was a prototype: the Edge Functions trusted a
-- user id in the request body, booked by reading and then writing
-- seats_available (which can oversell), had no booking row, and opened a claim
-- after the first driver accepted even when the middle of the route had no
-- driver. This migration fixes the database side:
--
--   * every mutation runs as the signed-in user and ignores ids in the body
--   * a claim opens only when every hop has a driver
--   * chain_book_ride() locks the claim and its segments, checks that the
--     chosen stops are covered without gaps, takes the seats, and writes a
--     chain_booking + chain_booking_segments row (a real, cancellable booking)
--   * chain_cancel_booking() gives the seats back
--
-- A chain booking is not yet a paid booking: payments for chain rides arrive
-- with the payout phase. The fare it records is the sum of the chosen driver
-- legs, per seat.

-- ---------------------------------------------------------------------------
-- Codes and tables
-- ---------------------------------------------------------------------------

create function private.new_chain_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'CH' || string_agg(
    substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), ''
  )
  from generate_series(1, 6);
$$;

create type public.chain_booking_status as enum ('confirmed', 'cancelled', 'completed');

create table public.chain_bookings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default private.new_chain_code(),
  claim_id uuid not null references public.route_claims (id) on delete restrict,
  passenger_id uuid not null references public.profiles (id) on delete restrict,
  alight_seq smallint not null check (alight_seq > 0),
  passenger_count smallint not null default 1 check (passenger_count between 1 and 6),
  total_paise integer not null check (total_paise > 0),
  status public.chain_booking_status not null default 'confirmed',
  -- A retried tap sends the same key, so it gets the first booking back.
  idempotency_key text,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);

create index chain_bookings_passenger_idx on public.chain_bookings (passenger_id, created_at desc);
create index chain_bookings_claim_idx on public.chain_bookings (claim_id);
create unique index chain_bookings_idempotency_idx
  on public.chain_bookings (passenger_id, idempotency_key)
  where idempotency_key is not null;

create table public.chain_booking_segments (
  booking_id uuid not null references public.chain_bookings (id) on delete cascade,
  segment_id uuid not null references public.route_claim_segments (id) on delete restrict,
  seats smallint not null check (seats between 1 and 6),
  price_paise integer not null check (price_paise > 0),
  primary key (booking_id, segment_id)
);

create index chain_booking_segments_segment_idx on public.chain_booking_segments (segment_id);

comment on table public.chain_bookings is
  'One passenger booking across a chain route; seats are taken from each chosen driver segment.';
comment on table public.chain_booking_segments is
  'Which driver segments a chain booking used, and how many seats it took on each.';

-- ---------------------------------------------------------------------------
-- Choosing the driver segments for a journey
-- ---------------------------------------------------------------------------

-- The cheapest set of driver segments that covers every hop from 0 to
-- p_alight_seq. One segment can cover several hops; each segment is chosen
-- once. `covered_hops` says how many hops had a driver at all, so a gap in the
-- middle is visible to the caller.
create function private.chain_pick_segments(
  p_claim_id uuid,
  p_alight_seq smallint,
  p_passenger_count smallint
)
returns table (segment_ids uuid[], fare_paise integer, covered_hops integer)
language sql
stable
security definer
set search_path = ''
as $$
  with hops as (
    select generate_series(0, p_alight_seq - 1)::smallint as hop
  ),
  candidates as (
    select h.hop, s.id, s.price_paise, s.created_at
    from hops h
    join public.route_claim_segments s
      on s.claim_id = p_claim_id
     and s.status in ('accepted', 'active')
     and s.seats_available >= p_passenger_count
     and s.start_seq <= h.hop
     and s.end_seq > h.hop
  ),
  best as (
    select distinct on (hop) hop, id, price_paise
    from candidates
    order by hop, price_paise, created_at, id
  ),
  chosen as (
    select distinct id, price_paise from best
  )
  select
    coalesce(array_agg(c.id), '{}'::uuid[]),
    coalesce(sum(c.price_paise), 0)::integer,
    (select count(*)::integer from best)
  from chosen c;
$$;

-- The same view of a route for the apps: is the chosen stop fully covered,
-- what would it cost per seat, and how many seats are left.
create function public.chain_quote(
  p_claim_id uuid,
  p_alight_seq smallint default null,
  p_passenger_count smallint default 1
)
returns table (covered boolean, fare_paise integer, seats_available integer, segment_ids uuid[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claim public.route_claims;
  v_hops smallint;
  v_alight smallint;
  v_pick record;
  v_seats integer;
begin
  if p_passenger_count is null or p_passenger_count < 1 or p_passenger_count > 6 then
    raise exception 'Choose between 1 and 6 passengers.' using errcode = 'RT001';
  end if;

  select * into v_claim from public.route_claims c where c.id = p_claim_id;
  if not found then
    raise exception 'This chain route no longer exists.' using errcode = 'RT001';
  end if;
  if jsonb_typeof(v_claim.waypoints) <> 'array' or jsonb_array_length(v_claim.waypoints) < 2 then
    raise exception 'This chain route has no valid stops.' using errcode = 'RT001';
  end if;
  v_hops := (jsonb_array_length(v_claim.waypoints) - 1)::smallint;
  v_alight := coalesce(p_alight_seq, v_hops);
  if v_alight < 1 or v_alight > v_hops then
    raise exception 'Choose a stop on this route.' using errcode = 'RT001';
  end if;

  select * into v_pick from private.chain_pick_segments(p_claim_id, v_alight, p_passenger_count);

  select coalesce(min(s.seats_available), 0)::integer
  into v_seats
  from public.route_claim_segments s
  where s.claim_id = p_claim_id
    and s.status in ('accepted', 'active')
    and s.id = any (v_pick.segment_ids);

  return query select
    v_pick.covered_hops = v_alight,
    case when v_pick.covered_hops = v_alight then v_pick.fare_paise * p_passenger_count else 0 end,
    v_seats,
    v_pick.segment_ids;
end;
$$;

-- ---------------------------------------------------------------------------
-- Creating a claim (as the signed-in passenger)
-- ---------------------------------------------------------------------------

create function public.chain_create_claim(
  p_origin_hub_id uuid,
  p_destination_hub_id uuid,
  p_waypoints jsonb default '[]'::jsonb,
  p_base_fare_paise integer default 65000,
  p_per_km_paise integer default 250
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_points uuid[];
  v_raw text;
  v_hub uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to request a chain route.' using errcode = '42501';
  end if;
  if p_origin_hub_id is null or p_destination_hub_id is null or p_origin_hub_id = p_destination_hub_id then
    raise exception 'Choose a different origin and destination hub.' using errcode = 'RT001';
  end if;
  if jsonb_typeof(coalesce(p_waypoints, '[]'::jsonb)) <> 'array' then
    raise exception 'Waypoints must be a list of hubs.' using errcode = 'RT001';
  end if;
  if p_base_fare_paise is null or p_base_fare_paise < 10000 or p_base_fare_paise > 10000000 then
    raise exception 'Enter a target fare between ₹100 and ₹1,00,000.' using errcode = 'RT001';
  end if;
  if p_per_km_paise is null or p_per_km_paise < 0 or p_per_km_paise > 100000 then
    raise exception 'Enter a valid per-kilometre rate.' using errcode = 'RT001';
  end if;

  v_points := array[p_origin_hub_id];
  for v_raw in select jsonb_array_elements_text(coalesce(p_waypoints, '[]'::jsonb)) loop
    begin
      v_hub := v_raw::uuid;
    exception when invalid_text_representation then
      raise exception 'Waypoint "%" is not a hub.', v_raw using errcode = 'RT001';
    end;
    -- The ends are already there; skip duplicates instead of failing.
    if v_hub = p_origin_hub_id or v_hub = p_destination_hub_id or v_hub = any (v_points) then
      continue;
    end if;
    v_points := array_append(v_points, v_hub);
  end loop;
  v_points := array_append(v_points, p_destination_hub_id);

  if cardinality(v_points) > 10 then
    raise exception 'A chain route can have at most 8 stops between the ends.' using errcode = 'RT001';
  end if;

  if exists (
    select 1
    from unnest(v_points) as h(id)
    left join public.hubs hb on hb.id = h.id
    where hb.id is null or not hb.is_active
  ) then
    raise exception 'One of the hubs is not open for trips.' using errcode = 'RT001';
  end if;

  insert into public.route_claims (creator_id, origin_hub_id, destination_hub_id, waypoints, fare_config)
  values (
    v_uid,
    p_origin_hub_id,
    p_destination_hub_id,
    to_jsonb(v_points),
    jsonb_build_object('base_fare_paise', p_base_fare_paise, 'per_km_paise', p_per_km_paise)
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- A driver accepting one segment
-- ---------------------------------------------------------------------------

create function public.chain_accept_segment(
  p_claim_id uuid,
  p_start_seq smallint,
  p_end_seq smallint,
  p_seats_available smallint
)
returns table (segment_id uuid, price_paise integer, claim_active boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_claim public.route_claims;
  v_kyc public.kyc_status;
  v_hops smallint;
  v_price integer;
  v_id uuid;
  v_active boolean;
begin
  if v_uid is null then
    raise exception 'Sign in to accept a chain segment.' using errcode = '42501';
  end if;

  select d.kyc_status into v_kyc from public.drivers d where d.user_id = v_uid;
  if v_kyc is distinct from 'approved' then
    raise exception 'Your driver verification must be approved before you can accept segments.' using errcode = 'RT001';
  end if;
  if p_seats_available is null or p_seats_available < 1 or p_seats_available > 6 then
    raise exception 'Offer between 1 and 6 seats.' using errcode = 'RT001';
  end if;

  -- Accepting and booking must not cross: both take this row lock.
  select * into v_claim from public.route_claims c where c.id = p_claim_id for update;
  if not found then
    raise exception 'This chain route no longer exists.' using errcode = 'RT001';
  end if;
  if v_claim.status not in ('pending', 'active') then
    raise exception 'This chain route is no longer open.' using errcode = 'RT001';
  end if;
  if jsonb_typeof(v_claim.waypoints) <> 'array' or jsonb_array_length(v_claim.waypoints) < 2 then
    raise exception 'This chain route has no valid stops.' using errcode = 'RT001';
  end if;
  v_hops := (jsonb_array_length(v_claim.waypoints) - 1)::smallint;

  if p_start_seq is null or p_end_seq is null
     or p_start_seq < 0 or p_end_seq <= p_start_seq or p_end_seq > v_hops then
    raise exception 'Choose a segment between two stops on this route.' using errcode = 'RT001';
  end if;
  if exists (
    select 1 from public.route_claim_segments s
    where s.claim_id = p_claim_id and s.driver_id = v_uid
  ) then
    raise exception 'You have already accepted a segment on this route.' using errcode = 'RT001';
  end if;

  if jsonb_exists(v_claim.fare_config, 'base_fare_paise') then
    v_price := greatest(10000, round(
      (v_claim.fare_config->>'base_fare_paise')::numeric * (p_end_seq - p_start_seq) / v_hops
    )::integer);
  elsif jsonb_exists(v_claim.fare_config, 'per_km_paise') then
    v_price := greatest(10000, round(
      (v_claim.fare_config->>'per_km_paise')::numeric * (p_end_seq - p_start_seq) * 80
    )::integer);
  else
    v_price := greatest(10000, round(65000::numeric * (p_end_seq - p_start_seq) / v_hops)::integer);
  end if;

  insert into public.route_claim_segments
    (claim_id, driver_id, start_seq, end_seq, seats_available, price_paise, status)
  values
    (p_claim_id, v_uid, p_start_seq, p_end_seq, p_seats_available, v_price, 'accepted')
  returning id into v_id;

  -- Open the claim only when every hop has at least one driver.
  select bool_and(exists (
    select 1 from public.route_claim_segments s
    where s.claim_id = p_claim_id
      and s.status in ('accepted', 'active')
      and s.start_seq <= h.hop
      and s.end_seq > h.hop
  ))
  into v_active
  from generate_series(0, v_hops - 1) as h(hop);

  if coalesce(v_active, false) then
    update public.route_claims
    set status = 'active', updated_at = now()
    where id = p_claim_id and status = 'pending';
  end if;

  return query select v_id, v_price, coalesce(v_active, false);
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking (as the signed-in passenger)
-- ---------------------------------------------------------------------------

create function public.chain_book_ride(
  p_claim_id uuid,
  p_alight_seq smallint default null,
  p_passenger_count smallint default 1,
  p_idempotency_key text default null
)
returns table (
  booking_id uuid,
  booking_code text,
  total_paise integer,
  fare_paise integer,
  segment_count integer
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_claim public.route_claims;
  v_hops smallint;
  v_alight smallint;
  v_pick record;
  v_ids uuid[];
  v_fare integer;
  v_total integer;
  v_booking uuid;
  v_code text;
  v_updated integer;
  v_existing public.chain_bookings;
begin
  if v_uid is null then
    raise exception 'Sign in to book a chain ride.' using errcode = '42501';
  end if;
  if p_passenger_count is null or p_passenger_count < 1 or p_passenger_count > 6 then
    raise exception 'Choose between 1 and 6 passengers.' using errcode = 'RT001';
  end if;
  if v_key is not null and char_length(v_key) > 100 then
    raise exception 'Invalid booking request.' using errcode = 'RT001';
  end if;

  -- A retried tap gets the booking the first tap made, not a second one.
  if v_key is not null then
    select * into v_existing
    from public.chain_bookings b
    where b.passenger_id = v_uid and b.idempotency_key = v_key;
    if found then
      return query
      select b.id, b.code, b.total_paise,
             (select coalesce(sum(cbs.price_paise), 0)::integer
              from public.chain_booking_segments cbs where cbs.booking_id = b.id),
             (select count(*)::integer
              from public.chain_booking_segments cbs where cbs.booking_id = b.id)
      from public.chain_bookings b where b.id = v_existing.id;
      return;
    end if;
  end if;

  select * into v_claim from public.route_claims c where c.id = p_claim_id for update;
  if not found then
    raise exception 'This chain route no longer exists.' using errcode = 'RT001';
  end if;
  if v_claim.status <> 'active' then
    raise exception 'This route is still waiting for drivers on one or more legs.' using errcode = 'RT001';
  end if;
  if jsonb_typeof(v_claim.waypoints) <> 'array' or jsonb_array_length(v_claim.waypoints) < 2 then
    raise exception 'This chain route has no valid stops.' using errcode = 'RT001';
  end if;
  v_hops := (jsonb_array_length(v_claim.waypoints) - 1)::smallint;
  v_alight := coalesce(p_alight_seq, v_hops);
  if v_alight < 1 or v_alight > v_hops then
    raise exception 'Choose a stop on this route.' using errcode = 'RT001';
  end if;

  -- Fixed order, so two bookings on one claim queue instead of deadlocking.
  perform 1 from public.route_claim_segments s where s.claim_id = p_claim_id order by s.id for update;

  select * into v_pick from private.chain_pick_segments(p_claim_id, v_alight, p_passenger_count);
  if v_pick.covered_hops < v_alight then
    raise exception 'The whole route is not covered by drivers yet.' using errcode = 'RT001';
  end if;
  v_ids := v_pick.segment_ids;
  v_fare := v_pick.fare_paise;
  if v_ids is null or cardinality(v_ids) = 0 or v_fare <= 0 then
    raise exception 'No driver seats are available on this route.' using errcode = 'RT001';
  end if;

  perform 1 from public.route_claim_segments s where s.id = any (v_ids) order by s.id for update;
  if exists (
    select 1 from public.route_claim_segments s
    where s.id = any (v_ids) and s.seats_available < p_passenger_count
  ) then
    raise exception 'Seats on one of the legs were just taken. Try again.' using errcode = 'RT001';
  end if;

  update public.route_claim_segments s
  set seats_available = s.seats_available - p_passenger_count
  where s.id = any (v_ids) and s.seats_available >= p_passenger_count;
  get diagnostics v_updated = row_count;
  if v_updated <> cardinality(v_ids) then
    raise exception 'Seats on one of the legs were just taken. Try again.' using errcode = 'RT001';
  end if;

  v_total := v_fare * p_passenger_count;

  insert into public.chain_bookings
    (claim_id, passenger_id, alight_seq, passenger_count, total_paise, idempotency_key)
  values
    (p_claim_id, v_uid, v_alight, p_passenger_count, v_total, v_key)
  returning id, code into v_booking, v_code;

  insert into public.chain_booking_segments (booking_id, segment_id, seats, price_paise)
  select v_booking, s.id, p_passenger_count, s.price_paise
  from public.route_claim_segments s
  where s.id = any (v_ids);

  return query select v_booking, v_code, v_total, v_fare, cardinality(v_ids);
end;
$$;

-- ---------------------------------------------------------------------------
-- Cancelling a chain booking
-- ---------------------------------------------------------------------------

-- There is no chain payment yet, so a cancellation has nothing to refund; it
-- only gives the seats back. The payment phase will add the refund.
create function public.chain_cancel_booking(p_booking_id uuid)
returns table (refund_paise integer)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_booking public.chain_bookings;
begin
  if v_uid is null then
    raise exception 'Sign in to cancel this booking.' using errcode = '42501';
  end if;

  select * into v_booking
  from public.chain_bookings b
  where b.id = p_booking_id and b.passenger_id = v_uid
  for update;
  if not found then
    raise exception 'This chain booking is not one of yours.' using errcode = 'RT001';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'This booking cannot be cancelled.' using errcode = 'RT001';
  end if;

  perform 1
  from public.route_claim_segments s
  join public.chain_booking_segments cbs on cbs.segment_id = s.id
  where cbs.booking_id = p_booking_id
  order by s.id
  for update;

  update public.route_claim_segments s
  set seats_available = least(6, s.seats_available + cbs.seats)
  from public.chain_booking_segments cbs
  where cbs.booking_id = p_booking_id and s.id = cbs.segment_id;

  update public.chain_bookings
  set status = 'cancelled', cancelled_at = now()
  where id = p_booking_id;

  return query select 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants and row level security
-- ---------------------------------------------------------------------------

-- Chain data is read by the apps directly; every write goes through the
-- functions above, which run as their owner and check auth.uid() themselves.
grant select on public.route_claims to authenticated;
grant select on public.route_claim_segments to authenticated;

alter table public.chain_bookings enable row level security;
alter table public.chain_booking_segments enable row level security;

grant select on public.chain_bookings to authenticated;
grant select on public.chain_booking_segments to authenticated;

create policy "chain_bookings: passenger reads own" on public.chain_bookings
  for select to authenticated
  using (passenger_id = (select auth.uid()) or (select private.is_admin()));

create policy "chain_booking_segments: passenger reads own" on public.chain_booking_segments
  for select to authenticated
  using (exists (
    select 1 from public.chain_bookings b
    where b.id = booking_id
      and (b.passenger_id = (select auth.uid()) or (select private.is_admin()))
  ));

revoke execute on function public.chain_create_claim(uuid, uuid, jsonb, integer, integer) from public, anon, authenticated;
revoke execute on function public.chain_accept_segment(uuid, smallint, smallint, smallint) from public, anon, authenticated;
revoke execute on function public.chain_book_ride(uuid, smallint, smallint, text) from public, anon, authenticated;
revoke execute on function public.chain_quote(uuid, smallint, smallint) from public, anon, authenticated;
revoke execute on function public.chain_cancel_booking(uuid) from public, anon, authenticated;
revoke execute on function private.chain_pick_segments(uuid, smallint, smallint) from public, anon, authenticated;
revoke execute on function private.new_chain_code() from public, anon, authenticated;

grant execute on function public.chain_create_claim(uuid, uuid, jsonb, integer, integer) to authenticated;
grant execute on function public.chain_accept_segment(uuid, smallint, smallint, smallint) to authenticated;
grant execute on function public.chain_book_ride(uuid, smallint, smallint, text) to authenticated;
grant execute on function public.chain_quote(uuid, smallint, smallint) to authenticated;
grant execute on function public.chain_cancel_booking(uuid) to authenticated;
