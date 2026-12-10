-- Routo / Doorway: Chain Ride (Multi-driver trip segments)
-- Allows passengers to book long-distance trips across multiple drivers.
-- User creates a "claim route" with waypoints, drivers accept segments.

-- ---------------------------------------------------------------------------
-- 1. Status enums (must precede tables that reference them)
-- ---------------------------------------------------------------------------

do $$ begin
  create type public.route_claim_status as enum ('pending', 'active', 'completed', 'cancelled');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.route_claim_segment_status as enum ('accepted', 'active', 'completed', 'cancelled');
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 2. route_claims: User-created route claims with waypoints
-- ---------------------------------------------------------------------------

create table if not exists public.route_claims (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles (id) on delete cascade,
  origin_hub_id uuid not null references public.hubs (id) on delete restrict,
  destination_hub_id uuid not null references public.hubs (id) on delete restrict,
  waypoints jsonb not null default '[]'::jsonb,
  fare_config jsonb not null default '{}'::jsonb,
  status public.route_claim_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists route_claims_creator_idx on public.route_claims (creator_id);
create index if not exists route_claims_origin_idx on public.route_claims (origin_hub_id);
create index if not exists route_claims_destination_idx on public.route_claims (destination_hub_id);

-- ---------------------------------------------------------------------------
-- 3. route_claim_segments: Driver-accepted segments of a claim route
-- ---------------------------------------------------------------------------

create table if not exists public.route_claim_segments (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.route_claims (id) on delete cascade,
  driver_id uuid not null references public.drivers (user_id) on delete cascade,
  start_seq smallint not null check (start_seq >= 0),
  end_seq smallint not null check (end_seq > start_seq),
  seats_available smallint not null default 6 check (seats_available >= 0 and seats_available <= 6),
  price_paise integer not null check (price_paise > 0),
  status public.route_claim_segment_status not null default 'accepted',
  created_at timestamptz not null default now(),

  constraint route_claim_segments_unique_driver unique (claim_id, driver_id)
);

create index if not exists route_claim_segments_claim_idx on public.route_claim_segments (claim_id);
create index if not exists route_claim_segments_driver_idx on public.route_claim_segments (driver_id);

-- ---------------------------------------------------------------------------
-- 4. Update trips & trip_stops for chain rides
-- ---------------------------------------------------------------------------

alter table public.trips
  add column if not exists route_claim_id uuid references public.route_claims (id) on delete set null;

create index if not exists trips_route_claim_idx on public.trips (route_claim_id);

alter table public.trip_stops
  add column if not exists drop_order smallint null;

update public.trip_stops
set drop_order = case
  when kind = 'drop' then 1
  when kind = 'pickup' then 0
  else drop_order
end
where drop_order is null;

-- ---------------------------------------------------------------------------
-- 5. Row Level Security
-- ---------------------------------------------------------------------------

alter table public.route_claims enable row level security;
alter table public.route_claim_segments enable row level security;

create policy "Users can insert their own route claims"
  on public.route_claims for insert
  to authenticated
  with check (auth.uid() = creator_id);

create policy "Authenticated users can view open route claims"
  on public.route_claims for select
  to authenticated
  using (auth.uid() = creator_id or status in ('pending', 'active'));

create policy "Drivers can insert own route claim segments"
  on public.route_claim_segments for insert
  to authenticated
  with check (auth.uid() = driver_id);

create policy "Authenticated users can view route claim segments"
  on public.route_claim_segments for select
  to authenticated
  using (true);

comment on table public.route_claims is 'User-created chain ride routes with waypoints';
comment on table public.route_claim_segments is 'Driver-accepted segments of a chain ride';
comment on column public.route_claims.waypoints is 'JSON array of hub_ids representing the planned route';
comment on column public.route_claims.fare_config is 'Pricing breakdown for the full route';
