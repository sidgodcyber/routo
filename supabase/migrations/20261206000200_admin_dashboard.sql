-- Routo: phase 7, the admin dashboard (D83 to D88).
--
-- What staff need beyond KYC, payments and SOS: an overview, complaints,
-- hubs and routes, bookings and trips to look up, refunds by hand or by
-- decision, and the settings with their history. The dashboard runs as the
-- signed-in admin (D61); every function here checks that first.
--
-- Messages raised with SQLSTATE RT001 are shown to people as they are (D56).

create function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Only Routo staff can do this.' using errcode = 'RT001';
  end if;
end;
$$;

-- A name for a person in staff views: their name, a staff email, or a role.
create function private.person_label(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.full_name), ''), u.email, 'Routo staff')
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = p_id;
$$;

-- "Haldwani to Delhi"
create function private.trip_label(p_trip_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select oc.name || ' to ' || dc.name
  from public.trips t
  join public.routes r on r.id = t.route_id
  join public.cities oc on oc.id = r.origin_city_id
  join public.cities dc on dc.id = r.dest_city_id
  where t.id = p_trip_id;
$$;

-- 9876543210, +91 98765 43210, 919876543210 all become 919876543210.
create function private.normalize_phone(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d ~ '^[6-9][0-9]{9}$' then '91' || d
    when d ~ '^91[6-9][0-9]{9}$' then d
    when d ~ '^091[6-9][0-9]{9}$' then substr(d, 2)
    when d ~ '^0[6-9][0-9]{9}$' then '91' || substr(d, 2)
  end
  from (select regexp_replace(coalesce(p_text, ''), '[^0-9]', '', 'g') as d) x;
$$;

-- ---------------------------------------------------------------------------
-- Overview: what needs a person now, and today's trips (D83)
-- ---------------------------------------------------------------------------

create function public.ops_overview()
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
-- Complaints (D24, D84)
-- ---------------------------------------------------------------------------

-- Open and in-review complaints by deadline, or the last 100 closed ones.
create function public.complaint_queue(p_closed boolean default false)
returns table (
  id uuid,
  category public.complaint_category,
  status public.complaint_status,
  respond_by timestamptz,
  created_at timestamptz,
  resolved_at timestamptz,
  raised_by_name text,
  raised_by_phone text,
  raised_by_driver boolean,
  booking_code text,
  trip_label text,
  assigned_to_name text,
  summary text
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.category, c.status, c.respond_by, c.created_at, c.resolved_at,
         p.full_name, p.phone,
         exists (select 1 from public.trips t where t.id = coalesce(c.trip_id, l.trip_id) and t.driver_id = c.raised_by),
         b.code,
         private.trip_label(coalesce(c.trip_id, l.trip_id)),
         case when c.assigned_to is null then null else private.person_label(c.assigned_to) end,
         left(c.description, 140)
  from public.complaints c
  join public.profiles p on p.id = c.raised_by
  left join public.bookings b on b.id = c.booking_id
  left join lateral (select bl.trip_id from public.booking_legs bl where bl.booking_id = c.booking_id order by bl.seq limit 1) l on true
  where (select private.is_admin())
    and (case when p_closed then c.status in ('resolved', 'rejected') else c.status in ('open', 'in_review') end)
  order by
    case when p_closed then null else c.respond_by end asc nulls last,
    c.resolved_at desc nulls last
  limit 100;
$$;

-- One complaint with its booking, trip and every step so far.
create function public.complaint_detail(p_id uuid)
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
    'id', c.id,
    'category', c.category,
    'status', c.status,
    'description', c.description,
    'respond_by', c.respond_by,
    'first_response_at', c.first_response_at,
    'created_at', c.created_at,
    'resolved_at', c.resolved_at,
    'resolution', c.resolution,
    'assigned_to', c.assigned_to,
    'assigned_to_name', case when c.assigned_to is null then null else private.person_label(c.assigned_to) end,
    'raised_by', c.raised_by,
    'raised_by_name', p.full_name,
    'raised_by_phone', p.phone,
    'booking_id', c.booking_id,
    'booking_code', b.code,
    'trip_id', coalesce(c.trip_id, l.trip_id),
    'trip_label', private.trip_label(coalesce(c.trip_id, l.trip_id)),
    'trip_departure_at', t.departure_at,
    'driver_id', t.driver_id,
    'driver_name', dr.display_name,
    'driver_phone', dp.phone,
    'raised_by_driver', t.driver_id = c.raised_by,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'at', e.created_at,
        'from_status', e.from_status,
        'to_status', e.to_status,
        'note', e.note,
        'who', case
          when e.actor_id is null then 'System'
          when e.actor_id = c.raised_by then coalesce(nullif(btrim(p.full_name), ''), 'The person who raised it')
          else private.person_label(e.actor_id)
        end
      ) order by e.created_at, e.id)
      from public.complaint_events e where e.complaint_id = c.id
    ), '[]'::jsonb)
  )
  into v_result
  from public.complaints c
  join public.profiles p on p.id = c.raised_by
  left join public.bookings b on b.id = c.booking_id
  left join lateral (select bl.trip_id from public.booking_legs bl where bl.booking_id = c.booking_id order by bl.seq limit 1) l on true
  left join public.trips t on t.id = coalesce(c.trip_id, l.trip_id)
  left join public.drivers dr on dr.user_id = t.driver_id
  left join public.profiles dp on dp.id = t.driver_id
  where c.id = p_id;
  return v_result;
end;
$$;

-- A complaint that came in by phone or email, written down by staff on the
-- person's behalf. The booking, if given, must be theirs or one they drove.
create function public.complaint_log(
  p_phone text,
  p_booking_code text,
  p_category public.complaint_category,
  p_description text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_person uuid;
  v_booking uuid;
  v_trip uuid;
  v_id uuid;
begin
  perform private.require_admin();
  select id into v_person from public.profiles where phone = private.normalize_phone(p_phone);
  if v_person is null then
    raise exception 'No Routo account has this phone number.' using errcode = 'RT001';
  end if;

  if nullif(btrim(p_booking_code), '') is not null then
    select b.id, l.trip_id into v_booking, v_trip
    from public.bookings b
    join public.booking_legs l on l.booking_id = b.id
    join public.trips t on t.id = l.trip_id
    where b.code = upper(btrim(p_booking_code))
      and (b.passenger_id = v_person or t.driver_id = v_person)
    order by l.seq
    limit 1;
    if v_booking is null then
      raise exception 'Booking % is not one this person made or drove.', upper(btrim(p_booking_code)) using errcode = 'RT001';
    end if;
  end if;

  if char_length(btrim(coalesce(p_description, ''))) not between 10 and 4000 then
    raise exception 'Describe the complaint in 10 to 4,000 characters.' using errcode = 'RT001';
  end if;

  insert into public.complaints (raised_by, booking_id, trip_id, category, description)
  values (v_person, v_booking, v_trip, p_category, btrim(p_description))
  returning id into v_id;

  insert into public.complaint_events (complaint_id, actor_id, note)
  values (v_id, v_admin, 'Written down by staff from a call or message.');
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Hubs and routes (rule 3, D85)
-- ---------------------------------------------------------------------------

create function private.slugify(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(trim(both '-' from regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', '-', 'g')), '');
$$;

-- A slug not yet used in the table: haldwani-bus-stand, then -2, -3.
create function private.free_slug(p_table text, p_text text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_base text := coalesce(private.slugify(p_text), 'place');
  v_slug text := v_base;
  v_n integer := 1;
  v_taken boolean;
begin
  loop
    execute format('select exists (select 1 from public.%I where slug = $1)', p_table) into v_taken using v_slug;
    exit when not v_taken;
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;
  return v_slug;
end;
$$;

create function public.city_add(p_name text, p_state text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 60 or char_length(btrim(coalesce(p_state, ''))) not between 2 and 60 then
    raise exception 'Give the city''s name and state.' using errcode = 'RT001';
  end if;
  if exists (select 1 from public.cities where lower(name) = lower(btrim(p_name))) then
    raise exception '% is already a city.', btrim(p_name) using errcode = 'RT001';
  end if;
  insert into public.cities (slug, name, state)
  values (private.free_slug('cities', p_name), btrim(p_name), btrim(p_state))
  returning id into v_id;
  return v_id;
end;
$$;

-- Adds a hub (p_id null) or changes one. The slug is fixed when it is made.
create function public.hub_save(
  p_id uuid,
  p_city_id uuid,
  p_name text,
  p_address text,
  p_landmark text,
  p_lat double precision,
  p_lng double precision
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_name, ''))) not between 3 and 80 then
    raise exception 'Give the hub a name of 3 to 80 characters.' using errcode = 'RT001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between 6 and 38 or p_lng not between 68 and 98 then
    raise exception 'The pin must be in India: latitude 6 to 38, longitude 68 to 98.' using errcode = 'RT001';
  end if;
  if not exists (select 1 from public.cities where id = p_city_id) then
    raise exception 'Choose the hub''s city.' using errcode = 'RT001';
  end if;

  if p_id is null then
    insert into public.hubs (slug, city_id, name, address, landmark, lat, lng)
    values (private.free_slug('hubs', p_name), p_city_id, btrim(p_name), nullif(btrim(p_address), ''), nullif(btrim(p_landmark), ''), p_lat, p_lng)
    returning id into v_id;
  else
    update public.hubs
    set city_id = p_city_id, name = btrim(p_name), address = nullif(btrim(p_address), ''),
        landmark = nullif(btrim(p_landmark), ''), lat = p_lat, lng = p_lng
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'This hub could not be found.' using errcode = 'RT001';
    end if;
  end if;
  return v_id;
end;
$$;

create function public.route_add(p_origin_city_id uuid, p_dest_city_id uuid, p_distance_km integer, p_typical_minutes integer)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_admin();
  if p_origin_city_id is null or p_dest_city_id is null or p_origin_city_id = p_dest_city_id then
    raise exception 'Choose two different cities.' using errcode = 'RT001';
  end if;
  if coalesce(p_distance_km, 0) not between 1 and 3000 or coalesce(p_typical_minutes, 0) not between 10 and 3000 then
    raise exception 'Give the distance (1 to 3,000 km) and the usual time (10 to 3,000 minutes).' using errcode = 'RT001';
  end if;
  if exists (select 1 from public.routes where origin_city_id = p_origin_city_id and dest_city_id = p_dest_city_id) then
    raise exception 'This route already exists.' using errcode = 'RT001';
  end if;
  insert into public.routes (origin_city_id, dest_city_id, distance_km, typical_duration_min)
  values (p_origin_city_id, p_dest_city_id, p_distance_km, p_typical_minutes)
  returning id into v_id;
  return v_id;
end;
$$;

-- Adds a hub to the end of a route's pickups or drops.
create function public.route_stop_add(p_route_id uuid, p_hub_id uuid, p_kind public.stop_kind, p_offset_minutes integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if coalesce(p_offset_minutes, -1) not between 0 and 3000 then
    raise exception 'Give the minutes after the first pickup, 0 to 3,000.' using errcode = 'RT001';
  end if;
  if not exists (select 1 from public.hubs where id = p_hub_id and is_active) then
    raise exception 'Choose an open hub.' using errcode = 'RT001';
  end if;
  if exists (select 1 from public.route_hubs where route_id = p_route_id and hub_id = p_hub_id) then
    raise exception 'This hub is already on the route.' using errcode = 'RT001';
  end if;
  insert into public.route_hubs (route_id, hub_id, kind, seq, offset_minutes)
  values (
    p_route_id, p_hub_id, p_kind,
    coalesce((select max(seq) from public.route_hubs where route_id = p_route_id and kind = p_kind), 0) + 1,
    p_offset_minutes
  );
end;
$$;

-- Moves a stop one place earlier or later among the route's pickups or drops.
create function public.route_stop_move(p_route_id uuid, p_hub_id uuid, p_earlier boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind public.stop_kind;
  v_seq smallint;
  v_other uuid;
  v_other_seq smallint;
begin
  perform private.require_admin();
  select kind, seq into v_kind, v_seq from public.route_hubs where route_id = p_route_id and hub_id = p_hub_id for update;
  if v_kind is null then
    raise exception 'This stop is not on the route.' using errcode = 'RT001';
  end if;
  select hub_id, seq into v_other, v_other_seq
  from public.route_hubs
  where route_id = p_route_id and kind = v_kind
    and case when p_earlier then seq < v_seq else seq > v_seq end
  order by case when p_earlier then -seq else seq end
  limit 1
  for update;
  if v_other is null then
    return;
  end if;
  -- Through a free number, so the order stays unique at every step.
  update public.route_hubs set seq = 32000 where route_id = p_route_id and hub_id = p_hub_id;
  update public.route_hubs set seq = v_seq where route_id = p_route_id and hub_id = v_other;
  update public.route_hubs set seq = v_other_seq where route_id = p_route_id and hub_id = p_hub_id;
end;
$$;

-- Takes a hub off a route. A stop trips have used stays: their passengers'
-- bookings point at it. Closing the hub stops new trips using it instead.
create function public.route_stop_remove(p_route_id uuid, p_hub_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind public.stop_kind;
begin
  perform private.require_admin();
  if exists (select 1 from public.trip_stops where route_id = p_route_id and hub_id = p_hub_id) then
    raise exception 'Trips have used this stop, so it stays on the route. Close the hub to stop new trips using it.' using errcode = 'RT001';
  end if;
  delete from public.route_hubs where route_id = p_route_id and hub_id = p_hub_id returning kind into v_kind;
  if v_kind is null then
    return;
  end if;
  -- Close the gap, in order, through free numbers.
  update public.route_hubs set seq = seq + 16000 where route_id = p_route_id and kind = v_kind;
  update public.route_hubs rh
  set seq = n.rn
  from (
    select hub_id, row_number() over (order by seq) as rn
    from public.route_hubs where route_id = p_route_id and kind = v_kind
  ) n
  where rh.route_id = p_route_id and rh.hub_id = n.hub_id;
end;
$$;

-- Rule 3 once more: a closed hub takes no new trips (existing ones keep it).
create function private.trip_stops_open_hub()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  select name into v_name from public.hubs where id = new.hub_id and not is_active;
  if v_name is not null then
    raise exception '% is closed for now. Choose another stop.', v_name using errcode = 'RT001';
  end if;
  return new;
end;
$$;

create trigger trip_stops_05_open_hub
  before insert on public.trip_stops
  for each row execute function private.trip_stops_open_hub();

-- Every change to the network is in the audit log, with IDs only (D62).
create function private.network_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_verb text := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
begin
  if v_actor is null then
    return null; -- seed data and migrations
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id)
  values (v_actor, 'network.' || tg_table_name || '.' || v_verb, tg_table_name, coalesce(v_row->>'id', v_row->>'route_id'));
  return null;
end;
$$;

create trigger cities_audit after insert or update or delete on public.cities
  for each row execute function private.network_audit();
create trigger hubs_audit after insert or update or delete on public.hubs
  for each row execute function private.network_audit();
create trigger routes_audit after insert or update or delete on public.routes
  for each row execute function private.network_audit();
create trigger route_hubs_audit after insert or update or delete on public.route_hubs
  for each row execute function private.network_audit();

-- Each hub with how many upcoming trips stop there, for the hubs page.
create function public.hub_list()
returns table (
  id uuid,
  name text,
  city_id uuid,
  city_name text,
  address text,
  landmark text,
  lat double precision,
  lng double precision,
  is_active boolean,
  upcoming_trips integer,
  routes integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.name, h.city_id, c.name, h.address, h.landmark, h.lat, h.lng, h.is_active,
         (select count(distinct s.trip_id)::integer from public.trip_stops s join public.trips t on t.id = s.trip_id
          where s.hub_id = h.id and t.status in ('scheduled', 'booking_closed', 'in_progress')),
         (select count(*)::integer from public.route_hubs rh where rh.hub_id = h.id)
  from public.hubs h join public.cities c on c.id = h.city_id
  where (select private.is_admin())
  order by c.name, h.name;
$$;

-- ---------------------------------------------------------------------------
-- Bookings and trips, for staff to look up (D86)
-- ---------------------------------------------------------------------------

-- By booking code (RT...), phone number, or registration number.
create function public.booking_search(p_query text)
returns table (
  id uuid,
  code text,
  status public.booking_status,
  passenger_name text,
  passenger_phone text,
  trip_id uuid,
  trip_label text,
  departure_at timestamptz,
  seats integer,
  total_paise integer,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (
    select upper(regexp_replace(coalesce(p_query, ''), '\s', '', 'g')) as text,
           private.normalize_phone(p_query) as phone
  )
  select b.id, b.code, b.status, p.full_name, p.phone, l.trip_id, private.trip_label(l.trip_id), t.departure_at,
         (select count(*)::integer from public.booking_seats bs where bs.booking_leg_id = l.id),
         b.total_paise, b.created_at
  from public.bookings b
  join public.profiles p on p.id = b.passenger_id
  join lateral (select bl.id, bl.trip_id from public.booking_legs bl where bl.booking_id = b.id order by bl.seq limit 1) l on true
  join public.trips t on t.id = l.trip_id
  join public.vehicles v on v.id = t.vehicle_id
  cross join q
  where (select private.is_admin())
    and char_length(q.text) >= 4
    and (
      b.code = q.text
      or (q.phone is not null and (p.phone = q.phone or b.contact_phone = q.phone))
      or upper(v.registration_number) = q.text
    )
  order by t.departure_at desc
  limit 50;
$$;

create function public.booking_admin_view(p_id uuid)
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
        'by', case when r.initiated_by is null then null else private.person_label(r.initiated_by) end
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

-- Trips leaving on one day in India, with how full they are.
create function public.trips_on_day(p_day date)
returns table (
  id uuid,
  label text,
  status public.trip_status,
  departure_at timestamptz,
  driver_name text,
  driver_phone text,
  registration text,
  seats_total integer,
  seats_booked integer,
  started_at timestamptz,
  ended_at timestamptz,
  last_position_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, private.trip_label(t.id), t.status, t.departure_at, dr.display_name, dp.phone, v.registration_number,
         (select count(*)::integer from public.trip_seats s where s.trip_id = t.id and s.status <> 'blocked'),
         (select count(*)::integer from public.trip_seats s where s.trip_id = t.id and s.status = 'booked'),
         t.started_at, t.ended_at,
         (select max(recorded_at) from public.trip_locations loc where loc.trip_id = t.id)
  from public.trips t
  join public.drivers dr on dr.user_id = t.driver_id
  join public.profiles dp on dp.id = t.driver_id
  join public.vehicles v on v.id = t.vehicle_id
  where (select private.is_admin())
    and (t.departure_at at time zone 'Asia/Kolkata')::date = p_day
    and t.status <> 'draft'
  order by t.departure_at, t.id;
$$;

create function public.trip_admin_view(p_id uuid)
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
    'id', t.id,
    'label', private.trip_label(t.id),
    'status', t.status,
    'departure_at', t.departure_at,
    'booking_closes_at', t.booking_closes_at,
    'started_at', t.started_at,
    'ended_at', t.ended_at,
    'cancelled_at', t.cancelled_at,
    'cancel_reason', t.cancel_reason,
    'driver_id', t.driver_id,
    'driver_name', dr.display_name,
    'driver_phone', dp.phone,
    'vehicle_id', v.id,
    'registration', v.registration_number,
    'vehicle', v.make || ' ' || v.model || coalesce(', ' || v.color, ''),
    'stops', coalesce((
      select jsonb_agg(jsonb_build_object('hub', h.name, 'kind', s.kind, 'at', s.scheduled_at) order by s.scheduled_at, s.kind desc)
      from public.trip_stops s join public.hubs h on h.id = s.hub_id where s.trip_id = t.id
    ), '[]'::jsonb),
    'bookings', coalesce((
      select jsonb_agg(x order by x->>'code')
      from (
        select jsonb_build_object(
          'id', b.id, 'code', b.code, 'status', b.status, 'passenger_name', p.full_name, 'passenger_phone', p.phone,
          'seats', (select string_agg(ts.seat_code, ', ' order by ts.seat_no) from public.booking_seats bs
                    join public.trip_seats ts on ts.id = bs.trip_seat_id where bs.booking_leg_id = l.id and bs.status = 'active'),
          'total_paise', b.total_paise
        ) as x
        from public.booking_legs l
        join public.bookings b on b.id = l.booking_id
        join public.profiles p on p.id = b.passenger_id
        where l.trip_id = t.id and b.status in ('confirmed', 'completed', 'cancelled')
      ) rows
    ), '[]'::jsonb),
    'selfie_path', (select storage_path from public.trip_selfies where trip_id = t.id),
    'selfie_at', (select taken_at from public.trip_selfies where trip_id = t.id),
    'selfie_match', (select match_status from public.trip_selfies where trip_id = t.id),
    'position', (
      select jsonb_build_object('lat', loc.lat, 'lng', loc.lng, 'at', loc.recorded_at)
      from public.trip_locations loc where loc.trip_id = t.id order by loc.recorded_at desc limit 1
    ),
    'positions', (select count(*) from public.trip_locations loc where loc.trip_id = t.id),
    'sos', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'created_at', a.created_at) order by a.created_at)
      from public.sos_alerts a where a.trip_id = t.id
    ), '[]'::jsonb),
    'complaints', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status, 'category', c.category, 'created_at', c.created_at) order by c.created_at)
      from public.complaints c
      where c.trip_id = t.id
         or c.booking_id in (select l.booking_id from public.booking_legs l where l.trip_id = t.id)
    ), '[]'::jsonb)
  )
  into v_result
  from public.trips t
  join public.drivers dr on dr.user_id = t.driver_id
  join public.profiles dp on dp.id = t.driver_id
  join public.vehicles v on v.id = t.vehicle_id
  where t.id = p_id;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Refunds staff send by hand, or decide on (D87)
-- ---------------------------------------------------------------------------

-- What the provider said about a refund. A note is now added to the one
-- already there instead of replacing it, so the reason staff gave for their
-- refund survives Razorpay refusing it (D87).
create or replace function public.refund_record(p_refund_id uuid, p_provider_refund_id text, p_status public.refund_status, p_note text default null)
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
      note = case
        when p_note is null or note = p_note then note
        when note is null then p_note
        else left(note || ' · ' || p_note, 1000)
      end
  where id = p_refund_id;
$$;

-- A refund Razorpay did not take, sent by staff from the bank: recorded with
-- the bank or UPI reference, and off the list.
create function public.refund_mark_sent(p_refund_id uuid, p_reference text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status public.refund_status;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_reference, ''))) not between 4 and 80 then
    raise exception 'Give the bank or UPI reference of the transfer (4 to 80 characters).' using errcode = 'RT001';
  end if;
  select status into v_status from public.refunds where id = p_refund_id for update;
  if v_status is null then
    raise exception 'This refund could not be found.' using errcode = 'RT001';
  end if;
  if v_status <> 'failed' then
    raise exception 'Only a refund Razorpay did not take is sent by hand.' using errcode = 'RT001';
  end if;
  update public.refunds
  set status = 'processed', processed_at = now(),
      note = left(coalesce(note || ' · ', '') || 'Sent by hand, reference ' || btrim(p_reference) || '.', 1000)
  where id = p_refund_id;
  insert into public.audit_log (actor_id, action, entity, entity_id, before, after)
  values ((select auth.uid()), 'refund.sent_by_hand', 'refunds', p_refund_id::text,
          jsonb_build_object('status', 'failed'), jsonb_build_object('status', 'processed'));
end;
$$;

-- A refund staff decide on (a complaint, a goodwill gesture): any amount up
-- to what was paid and not yet refunded. It comes from Routo's share; the
-- driver's ledger is not touched (D87). Called by the payments function,
-- which then sends it to Razorpay.
create function public.refund_by_staff(p_booking_id uuid, p_amount_paise integer, p_note text, p_user_id uuid)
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
begin
  if not exists (select 1 from public.user_roles where user_id = p_user_id and role = 'admin') then
    raise exception 'Only Routo staff can do this.' using errcode = 'RT001';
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
  insert into public.audit_log (actor_id, action, entity, entity_id, after)
  values (p_user_id, 'refund.decided_by_staff', 'refunds', v_id::text, jsonb_build_object('status', 'pending'));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Settings history (D88)
-- ---------------------------------------------------------------------------

-- A change made by server code (no signed-in person) used to be credited to
-- whoever changed the settings last, because updated_by kept its old value.
-- Now it is credited to the person signed in, or to nobody (shown as System).
create or replace function private.platform_settings_track()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.id := true;
  new.updated_at := now();
  new.updated_by := case
    when (select auth.uid()) is not null then (select auth.uid())
    when new.updated_by is distinct from old.updated_by then new.updated_by
  end;

  insert into public.settings_history (old_values, new_values, changed_by)
  values (to_jsonb(old), to_jsonb(new), new.updated_by);

  return new;
end;
$$;

create function public.settings_history_list(p_limit integer default 30)
returns table (changed_at timestamptz, changed_by text, old_values jsonb, new_values jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select h.changed_at, case when h.changed_by is null then 'System' else private.person_label(h.changed_by) end,
         h.old_values, h.new_values
  from public.settings_history h
  where (select private.is_admin())
  order by h.changed_at desc, h.id desc
  limit greatest(1, least(p_limit, 200));
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------

revoke execute on function public.ops_overview() from public, anon;
revoke execute on function public.complaint_queue(boolean) from public, anon;
revoke execute on function public.complaint_detail(uuid) from public, anon;
revoke execute on function public.complaint_log(text, text, public.complaint_category, text) from public, anon;
revoke execute on function public.city_add(text, text) from public, anon;
revoke execute on function public.hub_save(uuid, uuid, text, text, text, double precision, double precision) from public, anon;
revoke execute on function public.route_add(uuid, uuid, integer, integer) from public, anon;
revoke execute on function public.route_stop_add(uuid, uuid, public.stop_kind, integer) from public, anon;
revoke execute on function public.route_stop_move(uuid, uuid, boolean) from public, anon;
revoke execute on function public.route_stop_remove(uuid, uuid) from public, anon;
revoke execute on function public.hub_list() from public, anon;
revoke execute on function public.booking_search(text) from public, anon;
revoke execute on function public.booking_admin_view(uuid) from public, anon;
revoke execute on function public.trips_on_day(date) from public, anon;
revoke execute on function public.trip_admin_view(uuid) from public, anon;
revoke execute on function public.refund_mark_sent(uuid, text) from public, anon;
revoke execute on function public.refund_by_staff(uuid, integer, text, uuid) from public, anon, authenticated;
revoke execute on function public.settings_history_list(integer) from public, anon;

grant execute on function public.ops_overview() to authenticated;
grant execute on function public.complaint_queue(boolean) to authenticated;
grant execute on function public.complaint_detail(uuid) to authenticated;
grant execute on function public.complaint_log(text, text, public.complaint_category, text) to authenticated;
grant execute on function public.city_add(text, text) to authenticated;
grant execute on function public.hub_save(uuid, uuid, text, text, text, double precision, double precision) to authenticated;
grant execute on function public.route_add(uuid, uuid, integer, integer) to authenticated;
grant execute on function public.route_stop_add(uuid, uuid, public.stop_kind, integer) to authenticated;
grant execute on function public.route_stop_move(uuid, uuid, boolean) to authenticated;
grant execute on function public.route_stop_remove(uuid, uuid) to authenticated;
grant execute on function public.hub_list() to authenticated;
grant execute on function public.booking_search(text) to authenticated;
grant execute on function public.booking_admin_view(uuid) to authenticated;
grant execute on function public.trips_on_day(date) to authenticated;
grant execute on function public.trip_admin_view(uuid) to authenticated;
grant execute on function public.refund_mark_sent(uuid, text) to authenticated;
grant execute on function public.refund_by_staff(uuid, integer, text, uuid) to service_role;
grant execute on function public.settings_history_list(integer) to authenticated;
