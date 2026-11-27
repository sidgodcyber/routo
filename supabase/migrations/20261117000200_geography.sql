-- Routo: cities, hubs and routes.
-- Rule 3: pickups and drops happen only at admin-defined hubs. There is no
-- free-text location anywhere in the schema; a trip stop is a foreign key to a
-- hub that an admin has attached to the route.

create table public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  state text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.hubs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  city_id uuid not null references public.cities (id) on delete restrict,
  name text not null,
  address text,
  landmark text,
  lat double precision not null check (lat between 6 and 38),
  lng double precision not null check (lng between 68 and 98),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index hubs_city_idx on public.hubs (city_id);

create trigger hubs_set_updated_at
  before update on public.hubs
  for each row execute function private.set_updated_at();

-- A route is one direction between two cities. Haldwani -> Delhi and
-- Delhi -> Haldwani are separate rows.
create table public.routes (
  id uuid primary key default gen_random_uuid(),
  origin_city_id uuid not null references public.cities (id) on delete restrict,
  dest_city_id uuid not null references public.cities (id) on delete restrict,
  distance_km integer not null check (distance_km > 0),
  typical_duration_min integer not null check (typical_duration_min > 0),
  -- Rule 7: the regular seat fare a "return trip deal" is compared with.
  -- Set by an admin. While it is null, no trip on the route can be a deal.
  reference_seat_fare_paise integer check (reference_seat_fare_paise > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint routes_distinct_cities check (origin_city_id <> dest_city_id),
  constraint routes_one_per_direction unique (origin_city_id, dest_city_id)
);

create trigger routes_set_updated_at
  before update on public.routes
  for each row execute function private.set_updated_at();

create type public.stop_kind as enum ('pickup', 'drop');

-- The hubs a route may use, in travel order. A hub on the way (Rudrapur on
-- Haldwani -> Delhi) can belong to another city.
create table public.route_hubs (
  route_id uuid not null references public.routes (id) on delete cascade,
  hub_id uuid not null references public.hubs (id) on delete restrict,
  kind public.stop_kind not null,
  seq smallint not null check (seq > 0),
  -- Typical minutes after the first pickup; used to pre-fill stop times.
  offset_minutes integer not null default 0 check (offset_minutes >= 0),
  primary key (route_id, hub_id),
  -- Target of the trip_stops foreign key: the hub must be on the route with that role.
  constraint route_hubs_route_hub_kind_key unique (route_id, hub_id, kind),
  constraint route_hubs_order_key unique (route_id, kind, seq)
);
