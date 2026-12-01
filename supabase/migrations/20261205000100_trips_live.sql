-- Routo: phase 6, the trip itself (D77 to D81).
--
-- * Bookings close on time by themselves, and the passenger list is frozen
--   then (rule 4, D23).
-- * The driver starts a trip with a selfie, shares location while it runs,
--   and ends it; ending writes the driver's earnings to the ledger (D8).
-- * Passengers follow the car, share a link with family, and can raise SOS.
--
-- Messages raised with SQLSTATE RT001 are shown to people as they are (D56).

alter table public.platform_settings
  add column trip_start_window_minutes integer not null default 30,
  add constraint platform_settings_start_window_range check (trip_start_window_minutes between 0 and 180);

-- ---------------------------------------------------------------------------
-- Selfies: a private bucket, one folder per driver (like KYC files, D52)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-selfies', 'trip-selfies', false, 5 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "trip-selfies: drivers upload to their own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'trip-selfies'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.has_role('driver'::public.user_role))
  );

create policy "trip-selfies: drivers read their own, admins read all" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'trip-selfies'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

-- ---------------------------------------------------------------------------
-- Bookings close, and the passenger list is frozen (rule 4)
-- ---------------------------------------------------------------------------

-- The passenger list as it stands: paid seats, in pickup order.
create function private.manifest_rows(p_trip_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(row_to_json(m) order by m.pickup_at, m.seat_no), '[]'::jsonb)
  from (
    select ts.seat_no, ts.seat_code, bs.passenger_name, bs.passenger_gender, bs.women_only_adjacent,
           ph.name as pickup_hub, ps.scheduled_at as pickup_at, dh.name as drop_hub, ds.scheduled_at as drop_at,
           b.code as booking_code
    from public.booking_seats bs
    join public.booking_legs l on l.id = bs.booking_leg_id
    join public.bookings b on b.id = l.booking_id
    join public.trip_seats ts on ts.id = bs.trip_seat_id
    join public.trip_stops ps on ps.id = l.pickup_stop_id
    join public.hubs ph on ph.id = ps.hub_id
    join public.trip_stops ds on ds.id = l.drop_stop_id
    join public.hubs dh on dh.id = ds.hub_id
    where l.trip_id = p_trip_id
      and bs.status = 'active'
      and b.status in ('confirmed', 'completed')
  ) m;
$$;

-- Closes one trip's bookings if their time has come: unpaid holds are let go,
-- the trip moves to booking_closed and its passenger list is frozen.
create function private.close_trip_bookings(p_trip_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_booking uuid;
  v_rows jsonb;
begin
  select * into v_trip from public.trips t where t.id = p_trip_id for update;
  if not found or v_trip.status <> 'scheduled' or v_trip.booking_closes_at > now() then
    return false;
  end if;

  perform 1 from public.trip_seats ts where ts.trip_id = p_trip_id order by ts.seat_no for update;
  for v_booking in
    select distinct b.id from public.bookings b join public.booking_legs l on l.booking_id = b.id
    where l.trip_id = p_trip_id and b.status = 'pending_payment'
  loop
    perform private.release_booking(v_booking, 'expired');
  end loop;

  update public.trips set status = 'booking_closed' where id = p_trip_id;
  v_rows := private.manifest_rows(p_trip_id);
  insert into public.trip_manifests (trip_id, snapshot, passenger_count)
  values (p_trip_id, jsonb_build_object('passengers', v_rows), jsonb_array_length(v_rows))
  on conflict (trip_id) do nothing;
  return true;
end;
$$;

-- Every trip whose bookings should have closed: run every minute (below).
create function private.close_due_bookings()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_trip uuid;
  v_count integer := 0;
begin
  for v_trip in
    select t.id from public.trips t where t.status = 'scheduled' and t.booking_closes_at <= now() order by t.booking_closes_at
  loop
    if private.close_trip_bookings(v_trip) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- The passenger list for the trip's driver (or an admin): frozen once
-- bookings close, a preview of paid seats until then.
create function public.trip_manifest(p_trip_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
  v_manifest public.trip_manifests;
begin
  select * into v_trip from public.trips t where t.id = p_trip_id;
  if not found or (v_trip.driver_id <> (select auth.uid()) and not (select private.is_admin())) then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;
  perform private.close_trip_bookings(p_trip_id);

  select * into v_manifest from public.trip_manifests m where m.trip_id = p_trip_id;
  if found then
    return jsonb_build_object('final', true, 'generated_at', v_manifest.generated_at, 'booking_closes_at', v_trip.booking_closes_at,
                              'passengers', v_manifest.snapshot -> 'passengers');
  end if;
  return jsonb_build_object('final', false, 'generated_at', null, 'booking_closes_at', v_trip.booking_closes_at,
                            'passengers', private.manifest_rows(p_trip_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Starting, tracking and ending a trip
-- ---------------------------------------------------------------------------

-- The driver starts the trip with a selfie taken now (uploaded to their
-- trip-selfies folder first). Face matching is a stub for now (D27, D78).
create function public.trip_start(p_trip_id uuid, p_selfie_path text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trip public.trips;
  v_window integer;
  v_from timestamptz;
begin
  select * into v_trip from public.trips t where t.id = p_trip_id and t.driver_id = v_uid for update;
  if not found then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;
  if v_trip.status = 'in_progress' then
    raise exception 'This trip has already started.' using errcode = 'RT001';
  end if;
  if v_trip.status not in ('scheduled', 'booking_closed') then
    raise exception 'Only a published trip can be started.' using errcode = 'RT001';
  end if;

  select ps.trip_start_window_minutes into v_window from public.platform_settings ps;
  v_from := greatest(v_trip.departure_at - make_interval(mins => v_window), v_trip.booking_closes_at);
  if now() < v_from then
    raise exception 'You can start this trip from %.', private.india_when(v_from) using errcode = 'RT001';
  end if;
  if exists (select 1 from public.trips t where t.driver_id = v_uid and t.status = 'in_progress') then
    raise exception 'End your other trip before starting this one.' using errcode = 'RT001';
  end if;

  if p_selfie_path is null
     or p_selfie_path !~ ('^' || v_uid::text || '/[A-Za-z0-9_-]{1,80}\.(jpg|jpeg|png|webp)$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'trip-selfies' and o.name = p_selfie_path) then
    raise exception 'Take a selfie to start the trip.' using errcode = 'RT001';
  end if;

  perform private.close_trip_bookings(p_trip_id);
  insert into public.trip_selfies (trip_id, driver_id, storage_path) values (p_trip_id, v_uid, p_selfie_path);
  update public.trips set status = 'in_progress', started_at = now() where id = p_trip_id;
end;
$$;

-- Location points from the driver's phone, in batches. Runs as the driver,
-- so the Phase 1 policy decides: only their own trip, only while it runs.
create function public.trip_locations_add(p_trip_id uuid, p_points jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if jsonb_typeof(p_points) is distinct from 'array' or jsonb_array_length(p_points) > 500 then
    raise exception 'Send between 0 and 500 points at a time.' using errcode = 'RT001';
  end if;
  insert into public.trip_locations (trip_id, lat, lng, accuracy_m, speed_mps, heading, recorded_at)
  select p_trip_id, x.lat, x.lng, x.accuracy_m, x.speed_mps, x.heading, x.recorded_at
  from jsonb_to_recordset(p_points) as x (lat double precision, lng double precision, accuracy_m real, speed_mps real, heading real, recorded_at timestamptz)
  -- A phone's clock can be a little ahead; points from the future or days ago are dropped.
  where x.recorded_at between now() - interval '1 day' and now() + interval '5 minutes';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Where the car is: for its driver, its paid passengers and admins.
create function private.trip_position(p_trip_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', t.status,
    'started_at', t.started_at,
    'ended_at', t.ended_at,
    'position', (
      select jsonb_build_object('lat', p.lat, 'lng', p.lng, 'recorded_at', p.recorded_at, 'speed_mps', p.speed_mps, 'heading', p.heading)
      from public.trip_locations p where p.trip_id = t.id order by p.recorded_at desc limit 1
    ),
    'trail', coalesce((
      select jsonb_agg(jsonb_build_array(q.lat, q.lng) order by q.recorded_at)
      from (select p.lat, p.lng, p.recorded_at from public.trip_locations p where p.trip_id = t.id order by p.recorded_at desc limit 200) q
    ), '[]'::jsonb)
  )
  from public.trips t
  where t.id = p_trip_id;
$$;

create function public.trip_live(p_trip_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.rides_trip(p_trip_id) or private.drives_trip(p_trip_id) or (select private.is_admin())) then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;
  return private.trip_position(p_trip_id);
end;
$$;

-- The driver ends the trip: bookings complete, and the ledger records what the
-- driver earned (D8): every paid seat, and seats cancelled after bookings
-- closed (no refund, settled as if travelled). Fees for cancelling earlier
-- stay with the platform.
create function public.trip_end(p_trip_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_trip public.trips;
begin
  select * into v_trip from public.trips t where t.id = p_trip_id and t.driver_id = (select auth.uid()) for update;
  if not found then
    raise exception 'This trip is not one of yours.' using errcode = 'RT001';
  end if;
  if v_trip.status <> 'in_progress' then
    raise exception 'Only a trip in progress can be ended.' using errcode = 'RT001';
  end if;

  update public.trips set status = 'completed', ended_at = now() where id = p_trip_id;
  update public.bookings b set status = 'completed'
  where b.status = 'confirmed' and exists (select 1 from public.booking_legs l where l.booking_id = b.id and l.trip_id = p_trip_id);

  -- Each earning seat: a fare entry, then its commission, in seat order.
  insert into public.ledger_entries (driver_id, entry_type, amount_paise, trip_id, booking_leg_id, booking_seat_id)
  select v_trip.driver_id, x.entry_type, x.amount, p_trip_id, x.leg_id, x.seat_id
  from (
    select ts.seat_no, bs.id as seat_id, l.id as leg_id, bs.fare_paise, bs.commission_paise
    from public.booking_seats bs
    join public.booking_legs l on l.id = bs.booking_leg_id
    join public.bookings b on b.id = l.booking_id
    join public.trip_seats ts on ts.id = bs.trip_seat_id
    where l.trip_id = p_trip_id
      and (
        (bs.status = 'active' and b.status = 'completed')
        or (bs.status = 'cancelled' and bs.refund_paise = 0 and bs.cancellation_fee_paise = 0)
      )
  ) e
  cross join lateral (
    values (1, 'trip_fare'::public.ledger_entry_type, e.fare_paise, e.leg_id, e.seat_id),
           (2, 'commission'::public.ledger_entry_type, -e.commission_paise, e.leg_id, e.seat_id)
  ) as x (step, entry_type, amount, leg_id, seat_id)
  where x.amount <> 0
  order by e.seat_no, x.step;

  -- Family links stop showing the car two hours after the trip ends.
  update public.trip_share_links set expires_at = least(expires_at, now() + interval '2 hours')
  where trip_id = p_trip_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Family share links (D26, D80)
-- ---------------------------------------------------------------------------

-- A passenger with a paid seat makes (or gets again) a link for family. It
-- works until a day after departure, or two hours after the trip ends.
create function public.share_link_create(p_booking_id uuid)
returns table (token text, expires_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_trip public.trips;
begin
  select t.* into v_trip
  from public.bookings b
  join public.booking_legs l on l.booking_id = b.id
  join public.trips t on t.id = l.trip_id
  where b.id = p_booking_id and b.passenger_id = v_uid and b.status in ('confirmed', 'completed');
  if not found then
    raise exception 'Only a paid booking of yours can be shared.' using errcode = 'RT001';
  end if;
  if v_trip.status in ('completed', 'cancelled') then
    raise exception 'This trip has ended.' using errcode = 'RT001';
  end if;

  return query
  select s.token, s.expires_at from public.trip_share_links s
  where s.booking_id = p_booking_id and s.revoked_at is null and s.expires_at > now()
  order by s.created_at desc limit 1;
  if found then
    return;
  end if;

  return query
  insert into public.trip_share_links (trip_id, booking_id, created_by, expires_at)
  values (v_trip.id, p_booking_id, v_uid, v_trip.departure_at + interval '1 day')
  returning trip_share_links.token, trip_share_links.expires_at;
end;
$$;

create function public.share_link_revoke(p_booking_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.trip_share_links set revoked_at = now()
  where booking_id = p_booking_id and created_by = (select auth.uid()) and revoked_at is null;
$$;

-- What the public tracking page shows for a token: the trip, the car, the
-- passenger's stops and where the car is. Null once the link has expired or
-- been revoked. Nothing about other passengers.
create function public.share_link_view(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'expires_at', s.expires_at,
    'origin', oc.name,
    'destination', dc.name,
    'departure_at', t.departure_at,
    'driver_name', dr.display_name,
    'vehicle', jsonb_build_object('make', v.make, 'model', v.model, 'color', v.color, 'registration', v.registration_number),
    'pickup', jsonb_build_object('hub', ph.name, 'at', ps.scheduled_at, 'lat', ph.lat, 'lng', ph.lng),
    'drop', jsonb_build_object('hub', dh.name, 'at', ds.scheduled_at, 'lat', dh.lat, 'lng', dh.lng),
    'live', private.trip_position(t.id)
  )
  from public.trip_share_links s
  join public.trips t on t.id = s.trip_id
  join public.vehicles v on v.id = t.vehicle_id
  join public.drivers dr on dr.user_id = t.driver_id
  join public.routes r on r.id = t.route_id
  join public.cities oc on oc.id = r.origin_city_id
  join public.cities dc on dc.id = r.dest_city_id
  join public.booking_legs l on l.booking_id = s.booking_id and l.trip_id = t.id
  join public.trip_stops ps on ps.id = l.pickup_stop_id
  join public.hubs ph on ph.id = ps.hub_id
  join public.trip_stops ds on ds.id = l.drop_stop_id
  join public.hubs dh on dh.id = ds.hub_id
  where s.token = p_token
    and char_length(p_token) >= 32
    and s.revoked_at is null
    and s.expires_at > now();
$$;

-- ---------------------------------------------------------------------------
-- SOS (D25, D81)
-- ---------------------------------------------------------------------------

-- Raises an SOS, from a booking or on its own. Always arrives open.
create function public.sos_raise(p_booking_id uuid, p_lat double precision, p_lng double precision, p_message text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_trip uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to raise an SOS.' using errcode = 'RT001';
  end if;
  if p_booking_id is not null then
    select l.trip_id into v_trip
    from public.bookings b join public.booking_legs l on l.booking_id = b.id
    where b.id = p_booking_id and b.passenger_id = v_uid;
  end if;
  insert into public.sos_alerts (raised_by, trip_id, booking_id, lat, lng, message)
  values (
    v_uid, v_trip, case when v_trip is null then null else p_booking_id end,
    case when p_lat between -90 and 90 then p_lat end,
    case when p_lng between -180 and 180 then p_lng end,
    left(nullif(btrim(p_message), ''), 500)
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- What staff see for each SOS: who, which trip and car, where.
create function public.sos_list(p_include_resolved boolean default false)
returns table (
  id uuid,
  status public.sos_status,
  created_at timestamptz,
  raised_by_name text,
  raised_by_phone text,
  lat double precision,
  lng double precision,
  message text,
  trip_id uuid,
  trip_label text,
  driver_name text,
  driver_phone text,
  vehicle text,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  resolution_note text
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.status, a.created_at, rp.full_name, rp.phone, a.lat, a.lng, a.message, a.trip_id,
         case when t.id is null then null else oc.name || ' to ' || dc.name end,
         dr.display_name, dp.phone,
         case when v.id is null then null else v.registration_number || ' (' || v.make || ' ' || v.model || ')' end,
         a.acknowledged_at, a.resolved_at, a.resolution_note
  from public.sos_alerts a
  join public.profiles rp on rp.id = a.raised_by
  left join public.trips t on t.id = a.trip_id
  left join public.routes r on r.id = t.route_id
  left join public.cities oc on oc.id = r.origin_city_id
  left join public.cities dc on dc.id = r.dest_city_id
  left join public.drivers dr on dr.user_id = t.driver_id
  left join public.profiles dp on dp.id = t.driver_id
  left join public.vehicles v on v.id = t.vehicle_id
  where (select private.is_admin())
    and (p_include_resolved or a.status <> 'resolved')
  order by (a.status = 'open') desc, a.created_at desc
  limit 100;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on function public.trip_manifest(uuid) from public, anon;
revoke execute on function public.trip_start(uuid, text) from public, anon;
revoke execute on function public.trip_locations_add(uuid, jsonb) from public, anon;
revoke execute on function public.trip_live(uuid) from public, anon;
revoke execute on function public.trip_end(uuid) from public, anon;
revoke execute on function public.share_link_create(uuid) from public, anon;
revoke execute on function public.share_link_revoke(uuid) from public, anon;
revoke execute on function public.sos_raise(uuid, double precision, double precision, text) from public, anon;
revoke execute on function public.sos_list(boolean) from public, anon;
grant execute on function public.trip_manifest(uuid) to authenticated;
grant execute on function public.trip_start(uuid, text) to authenticated;
grant execute on function public.trip_locations_add(uuid, jsonb) to authenticated;
grant execute on function public.trip_live(uuid) to authenticated;
grant execute on function public.trip_end(uuid) to authenticated;
grant execute on function public.share_link_create(uuid) to authenticated;
grant execute on function public.share_link_revoke(uuid) to authenticated;
grant execute on function public.sos_raise(uuid, double precision, double precision, text) to authenticated;
grant execute on function public.sos_list(boolean) to authenticated;
-- The family page has no account: the token is the key.
revoke execute on function public.share_link_view(text) from public;
grant execute on function public.share_link_view(text) to anon, authenticated;

-- Bookings close every minute where pg_cron is available (Supabase; not the test database).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('routo-close-due-bookings', '* * * * *', 'select private.close_due_bookings()');
  end if;
end;
$$;
