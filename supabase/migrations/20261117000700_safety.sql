-- Routo: manifest, live tracking, SOS, ratings and complaints.

-- ---------------------------------------------------------------------------
-- Manifest (rule 4): a frozen snapshot of names, seats and hubs, taken when
-- bookings close. The PDF is rendered from this snapshot.
-- ---------------------------------------------------------------------------

create table public.trip_manifests (
  trip_id uuid primary key references public.trips (id) on delete restrict,
  snapshot jsonb not null,
  passenger_count smallint not null check (passenger_count >= 0),
  pdf_path text,
  generated_at timestamptz not null default now()
);

create function private.trip_manifests_freeze()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE'
     or new.trip_id <> old.trip_id
     or new.snapshot is distinct from old.snapshot
     or new.passenger_count <> old.passenger_count
     or new.generated_at <> old.generated_at then
    raise exception 'A manifest is final once generated' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger trip_manifests_freeze
  before update or delete on public.trip_manifests
  for each row execute function private.trip_manifests_freeze();

-- ---------------------------------------------------------------------------
-- Start-of-trip selfie. Face matching is a later integration; the result
-- columns are here so it can be plugged in without a migration.
-- ---------------------------------------------------------------------------

create type public.face_match_status as enum ('not_checked', 'matched', 'mismatch');

create table public.trip_selfies (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete restrict,
  driver_id uuid not null references public.drivers (user_id) on delete restrict,
  storage_path text not null,
  taken_at timestamptz not null default now(),
  match_status public.face_match_status not null default 'not_checked',
  match_score numeric(5, 4) check (match_score between 0 and 1),
  constraint trip_selfies_one_per_trip unique (trip_id)
);

-- ---------------------------------------------------------------------------
-- Live tracking
-- ---------------------------------------------------------------------------

create table public.trip_locations (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy_m real,
  speed_mps real,
  heading real,
  recorded_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index trip_locations_latest_idx on public.trip_locations (trip_id, recorded_at desc);

-- A public link a passenger can send to family. The token is the only secret;
-- the page behind it is served by a server function, never by direct table access.
create table public.trip_share_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  trip_id uuid not null references public.trips (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index trip_share_links_trip_idx on public.trip_share_links (trip_id);

-- ---------------------------------------------------------------------------
-- SOS
-- ---------------------------------------------------------------------------

create type public.sos_status as enum ('open', 'acknowledged', 'resolved');

create table public.sos_alerts (
  id uuid primary key default gen_random_uuid(),
  raised_by uuid not null references public.profiles (id) on delete restrict,
  trip_id uuid references public.trips (id) on delete restrict,
  booking_id uuid references public.bookings (id) on delete restrict,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  message text,
  status public.sos_status not null default 'open',
  acknowledged_by uuid references public.profiles (id),
  acknowledged_at timestamptz,
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now()
);

create index sos_alerts_open_idx on public.sos_alerts (created_at desc) where status <> 'resolved';

-- A passenger raising an SOS can never be blocked by a wrong field: the guard
-- forces a clean, open alert whatever the client sent.
create function private.sos_alerts_client_guard()
returns trigger
language plpgsql
as $$
begin
  if private.is_client() and not private.is_admin() then
    new.status := 'open';
    new.acknowledged_by := null;
    new.acknowledged_at := null;
    new.resolved_by := null;
    new.resolved_at := null;
    new.resolution_note := null;
    new.created_at := now();
  end if;
  return new;
end;
$$;

create trigger sos_alerts_10_client_guard
  before insert on public.sos_alerts
  for each row execute function private.sos_alerts_client_guard();

-- ---------------------------------------------------------------------------
-- Ratings, both ways, one per direction per ride.
-- ---------------------------------------------------------------------------

create type public.rating_direction as enum ('passenger_to_driver', 'driver_to_passenger');

create table public.ratings (
  id uuid primary key default gen_random_uuid(),
  booking_leg_id uuid not null references public.booking_legs (id) on delete restrict,
  direction public.rating_direction not null,
  rater_id uuid not null references public.profiles (id) on delete restrict,
  ratee_id uuid not null references public.profiles (id) on delete restrict,
  stars smallint not null check (stars between 1 and 5),
  comment text check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  constraint ratings_one_per_direction unique (booking_leg_id, direction),
  constraint ratings_not_self check (rater_id <> ratee_id)
);

create index ratings_ratee_idx on public.ratings (ratee_id);

-- ---------------------------------------------------------------------------
-- Complaints: a status and a deadline to respond by.
-- ---------------------------------------------------------------------------

create type public.complaint_category as enum (
  'driver_behaviour', 'vehicle_condition', 'safety', 'payment_or_refund',
  'delay_or_no_show', 'passenger_behaviour', 'other'
);
create type public.complaint_status as enum ('open', 'in_review', 'resolved', 'rejected');

create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  raised_by uuid not null references public.profiles (id) on delete restrict,
  booking_id uuid references public.bookings (id) on delete restrict,
  trip_id uuid references public.trips (id) on delete restrict,
  category public.complaint_category not null,
  description text not null check (char_length(btrim(description)) between 10 and 4000),
  status public.complaint_status not null default 'open',
  -- Set by trigger: created_at + the platform's response time.
  respond_by timestamptz not null,
  first_response_at timestamptz,
  assigned_to uuid references public.profiles (id),
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint complaints_closed_has_resolution
    check (status not in ('resolved', 'rejected') or (resolution is not null and resolved_at is not null))
);

create index complaints_queue_idx on public.complaints (respond_by) where status in ('open', 'in_review');
create index complaints_raised_by_idx on public.complaints (raised_by);

create trigger complaints_set_updated_at
  before update on public.complaints
  for each row execute function private.set_updated_at();

create function private.complaints_client_guard()
returns trigger
language plpgsql
as $$
begin
  if private.is_client() and not private.is_admin() then
    new.status := 'open';
    new.first_response_at := null;
    new.assigned_to := null;
    new.resolution := null;
    new.resolved_at := null;
    new.created_at := now();
  end if;
  return new;
end;
$$;

create trigger complaints_10_client_guard
  before insert on public.complaints
  for each row execute function private.complaints_client_guard();

create function private.complaints_set_deadline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hours integer;
begin
  if tg_op = 'INSERT' then
    select complaint_response_hours into v_hours from public.platform_settings;
    new.respond_by := new.created_at + make_interval(hours => v_hours);
    return new;
  end if;

  -- The deadline is fixed when the complaint is raised.
  new.respond_by := old.respond_by;

  if new.status is distinct from old.status then
    if old.status = 'open' and new.first_response_at is null then
      new.first_response_at := now();
    end if;
    if new.status in ('resolved', 'rejected') and new.resolved_at is null then
      new.resolved_at := now();
    end if;
  end if;

  return new;
end;
$$;

create trigger complaints_20_set_deadline
  before insert or update on public.complaints
  for each row execute function private.complaints_set_deadline();

create table public.complaint_events (
  id bigint generated always as identity primary key,
  complaint_id uuid not null references public.complaints (id) on delete cascade,
  actor_id uuid references public.profiles (id),
  from_status public.complaint_status,
  to_status public.complaint_status,
  note text,
  created_at timestamptz not null default now(),
  constraint complaint_events_has_content check (note is not null or to_status is not null)
);

create index complaint_events_complaint_idx on public.complaint_events (complaint_id, created_at);

-- Every status change is recorded without relying on the caller to do it.
create function private.complaints_log_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.complaint_events (complaint_id, actor_id, to_status)
    values (new.id, new.raised_by, new.status);
  elsif new.status is distinct from old.status then
    insert into public.complaint_events (complaint_id, actor_id, from_status, to_status, note)
    values (new.id, (select auth.uid()), old.status, new.status, new.resolution);
  end if;
  return new;
end;
$$;

create trigger complaints_30_log_status
  after insert or update on public.complaints
  for each row execute function private.complaints_log_status();
