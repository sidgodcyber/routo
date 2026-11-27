-- Routo: row level security for every table.
--
-- Two layers, both required:
--   1. GRANT  - which operations a role may attempt on a table at all.
--   2. POLICY - which rows that role may touch.
-- Anything not granted here is denied. Seats, bookings, payments, refunds and
-- the ledger have no client write access at all: they change only inside
-- server functions (added in later phases) and the service role.
--
-- Policies that need to look at another protected table call a SECURITY
-- DEFINER helper in `private`. That keeps policies from recursing into each other.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.drives_trip(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip_id and t.driver_id = (select auth.uid())
  );
$$;

-- The driver may still edit the trip's stops: it is theirs and not yet published.
create function private.can_edit_trip(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
    where t.id = p_trip_id
      and t.driver_id = (select auth.uid())
      and t.status = 'draft'
  );
$$;

create function private.owns_booking(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings b
    where b.id = p_booking_id and b.passenger_id = (select auth.uid())
  );
$$;

-- A driver sees a booking on one of their trips once it has been paid for.
create function private.drives_booking(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.bookings b
    join public.booking_legs l on l.booking_id = b.id
    join public.trips t on t.id = l.trip_id
    where b.id = p_booking_id
      and b.status in ('confirmed', 'completed', 'cancelled')
      and b.confirmed_at is not null
      and t.driver_id = (select auth.uid())
  );
$$;

-- The user has a paid seat on this trip (for live tracking).
create function private.rides_trip(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.booking_legs l
    join public.bookings b on b.id = l.booking_id
    where l.trip_id = p_trip_id
      and b.passenger_id = (select auth.uid())
      and b.status in ('confirmed', 'completed')
  );
$$;

create function private.owns_complaint(p_complaint_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.complaints c
    where c.id = p_complaint_id and c.raised_by = (select auth.uid())
  );
$$;

-- ---------------------------------------------------------------------------
-- Grants. Start from nothing.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Browsing without an account: reference data and published trips.
grant select on
  public.platform_settings, public.cities, public.hubs, public.routes, public.route_hubs,
  public.seat_layouts, public.seat_layout_seats,
  public.drivers, public.vehicles, public.trips, public.trip_stops, public.trip_seats
to anon;

grant select on all tables in schema public to authenticated;

grant update on public.profiles to authenticated;
grant insert, delete on public.user_roles to authenticated;
grant update on public.platform_settings to authenticated;
grant insert on public.audit_log to authenticated;
grant insert, update, delete on
  public.cities, public.hubs, public.routes, public.route_hubs,
  public.seat_layouts, public.seat_layout_seats
to authenticated;
grant insert, update on public.drivers to authenticated;
grant insert, update, delete on public.vehicles to authenticated;
grant insert, update, delete on public.driver_documents to authenticated;
grant insert, update on public.driver_payout_accounts to authenticated;
grant insert, update, delete on public.trips to authenticated;
grant insert, update, delete on public.trip_stops to authenticated;
grant update on public.trip_seats to authenticated;
grant insert on public.trip_locations to authenticated;
grant insert on public.trip_selfies to authenticated;
grant insert, update on public.sos_alerts to authenticated;
grant insert, update on public.complaints to authenticated;
grant insert on public.complaint_events to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security: on for every table in the schema.
-- ---------------------------------------------------------------------------

do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
  loop
    execute format('alter table public.%I enable row level security', t.relname);
  end loop;
end;
$$;

-- Identity -------------------------------------------------------------------

create policy "profiles: read own, admin reads all" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

create policy "profiles: update own, admin updates all" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

create policy "user_roles: read own, admin reads all" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy "user_roles: admin grants" on public.user_roles
  for insert to authenticated
  with check ((select private.is_admin()));

create policy "user_roles: admin revokes" on public.user_roles
  for delete to authenticated
  using ((select private.is_admin()));

-- Settings and audit ---------------------------------------------------------

create policy "platform_settings: anyone reads" on public.platform_settings
  for select to anon, authenticated
  using (true);

create policy "platform_settings: admin updates" on public.platform_settings
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "settings_history: admin reads" on public.settings_history
  for select to authenticated
  using ((select private.is_admin()));

create policy "audit_log: admin reads" on public.audit_log
  for select to authenticated
  using ((select private.is_admin()));

create policy "audit_log: admin writes own actions" on public.audit_log
  for insert to authenticated
  with check ((select private.is_admin()) and actor_id = (select auth.uid()));

-- Reference data: everyone reads, admins manage --------------------------------

create policy "cities: anyone reads active" on public.cities
  for select to anon, authenticated
  using (is_active or (select private.is_admin()));
create policy "cities: admin inserts" on public.cities
  for insert to authenticated with check ((select private.is_admin()));
create policy "cities: admin updates" on public.cities
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "cities: admin deletes" on public.cities
  for delete to authenticated using ((select private.is_admin()));

-- Inactive hubs stay readable so old bookings can still show where they went.
create policy "hubs: anyone reads" on public.hubs
  for select to anon, authenticated
  using (true);
create policy "hubs: admin inserts" on public.hubs
  for insert to authenticated with check ((select private.is_admin()));
create policy "hubs: admin updates" on public.hubs
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "hubs: admin deletes" on public.hubs
  for delete to authenticated using ((select private.is_admin()));

create policy "routes: anyone reads" on public.routes
  for select to anon, authenticated
  using (true);
create policy "routes: admin inserts" on public.routes
  for insert to authenticated with check ((select private.is_admin()));
create policy "routes: admin updates" on public.routes
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "routes: admin deletes" on public.routes
  for delete to authenticated using ((select private.is_admin()));

create policy "route_hubs: anyone reads" on public.route_hubs
  for select to anon, authenticated
  using (true);
create policy "route_hubs: admin inserts" on public.route_hubs
  for insert to authenticated with check ((select private.is_admin()));
create policy "route_hubs: admin updates" on public.route_hubs
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "route_hubs: admin deletes" on public.route_hubs
  for delete to authenticated using ((select private.is_admin()));

create policy "seat_layouts: anyone reads" on public.seat_layouts
  for select to anon, authenticated
  using (true);
create policy "seat_layouts: admin inserts" on public.seat_layouts
  for insert to authenticated with check ((select private.is_admin()));
create policy "seat_layouts: admin updates" on public.seat_layouts
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "seat_layouts: admin deletes" on public.seat_layouts
  for delete to authenticated using ((select private.is_admin()));

create policy "seat_layout_seats: anyone reads" on public.seat_layout_seats
  for select to anon, authenticated
  using (true);
create policy "seat_layout_seats: admin inserts" on public.seat_layout_seats
  for insert to authenticated with check ((select private.is_admin()));
create policy "seat_layout_seats: admin updates" on public.seat_layout_seats
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "seat_layout_seats: admin deletes" on public.seat_layout_seats
  for delete to authenticated using ((select private.is_admin()));

-- Drivers and vehicles ---------------------------------------------------------

create policy "drivers: anyone reads approved" on public.drivers
  for select to anon, authenticated
  using (kyc_status = 'approved');

create policy "drivers: read own, admin reads all" on public.drivers
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy "drivers: start own KYC" on public.drivers
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "drivers: update own, admin updates all" on public.drivers
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

create policy "vehicles: anyone reads approved" on public.vehicles
  for select to anon, authenticated
  using (status = 'approved');

create policy "vehicles: read own, admin reads all" on public.vehicles
  for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "vehicles: add own" on public.vehicles
  for insert to authenticated
  with check (driver_id = (select auth.uid()));

create policy "vehicles: update own, admin updates all" on public.vehicles
  for update to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()))
  with check (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "vehicles: delete own unreviewed" on public.vehicles
  for delete to authenticated
  using (driver_id = (select auth.uid()) and status = 'pending');

create policy "driver_documents: read own, admin reads all" on public.driver_documents
  for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "driver_documents: upload own" on public.driver_documents
  for insert to authenticated
  with check (driver_id = (select auth.uid()));

create policy "driver_documents: admin reviews" on public.driver_documents
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "driver_documents: delete own unreviewed" on public.driver_documents
  for delete to authenticated
  using (driver_id = (select auth.uid()) and status = 'pending');

create policy "driver_payout_accounts: read own, admin reads all" on public.driver_payout_accounts
  for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "driver_payout_accounts: add own" on public.driver_payout_accounts
  for insert to authenticated
  with check (driver_id = (select auth.uid()));

create policy "driver_payout_accounts: update own, admin updates all" on public.driver_payout_accounts
  for update to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()))
  with check (driver_id = (select auth.uid()) or (select private.is_admin()));

-- Trips -----------------------------------------------------------------------

create policy "trips: anyone reads published" on public.trips
  for select to anon, authenticated
  using (status <> 'draft');

create policy "trips: read own drafts, admin reads all" on public.trips
  for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "trips: create own" on public.trips
  for insert to authenticated
  with check (driver_id = (select auth.uid()));

create policy "trips: update own, admin updates all" on public.trips
  for update to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()))
  with check (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "trips: delete own drafts" on public.trips
  for delete to authenticated
  using (driver_id = (select auth.uid()) and status = 'draft');

-- A stop or seat is visible exactly when its trip is: the subquery on trips is
-- itself filtered by the trips policies above.
create policy "trip_stops: visible with the trip" on public.trip_stops
  for select to anon, authenticated
  using (exists (select 1 from public.trips t where t.id = trip_id));

create policy "trip_stops: driver adds to own draft" on public.trip_stops
  for insert to authenticated
  with check ((select private.is_admin()) or private.can_edit_trip(trip_id));

create policy "trip_stops: driver edits own draft" on public.trip_stops
  for update to authenticated
  using ((select private.is_admin()) or private.can_edit_trip(trip_id))
  with check ((select private.is_admin()) or private.can_edit_trip(trip_id));

create policy "trip_stops: driver removes from own draft" on public.trip_stops
  for delete to authenticated
  using ((select private.is_admin()) or private.can_edit_trip(trip_id));

create policy "trip_seats: visible with the trip" on public.trip_seats
  for select to anon, authenticated
  using (exists (select 1 from public.trips t where t.id = trip_id));

-- The trigger trip_seats_10_client_guard limits this to price and blocked state.
create policy "trip_seats: driver reprices or blocks own" on public.trip_seats
  for update to authenticated
  using ((select private.is_admin()) or private.drives_trip(trip_id))
  with check ((select private.is_admin()) or private.drives_trip(trip_id));

-- Bookings and money: read only for clients -----------------------------------

create policy "bookings: passenger, trip driver or admin reads" on public.bookings
  for select to authenticated
  using (
    passenger_id = (select auth.uid())
    or (select private.is_admin())
    or private.drives_booking(id)
  );

create policy "booking_legs: readable with the booking" on public.booking_legs
  for select to authenticated
  using (
    (select private.is_admin())
    or private.owns_booking(booking_id)
    or private.drives_booking(booking_id)
  );

create policy "booking_seats: readable with the booking" on public.booking_seats
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1 from public.booking_legs l
      where l.id = booking_leg_id
    )
  );

create policy "payments: passenger or admin reads" on public.payments
  for select to authenticated
  using ((select private.is_admin()) or private.owns_booking(booking_id));

create policy "refunds: passenger or admin reads" on public.refunds
  for select to authenticated
  using ((select private.is_admin()) or private.owns_booking(booking_id));

create policy "payment_events: admin reads" on public.payment_events
  for select to authenticated
  using ((select private.is_admin()));

create policy "ledger_entries: driver reads own, admin reads all" on public.ledger_entries
  for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "payouts: driver reads own, admin reads all" on public.payouts
  for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "payout_items: readable with the payout" on public.payout_items
  for select to authenticated
  using (exists (select 1 from public.payouts p where p.id = payout_id));

-- Safety -----------------------------------------------------------------------

create policy "trip_manifests: trip driver or admin reads" on public.trip_manifests
  for select to authenticated
  using ((select private.is_admin()) or private.drives_trip(trip_id));

create policy "trip_selfies: trip driver or admin reads" on public.trip_selfies
  for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.is_admin()));

create policy "trip_selfies: driver adds for own trip" on public.trip_selfies
  for insert to authenticated
  with check (driver_id = (select auth.uid()) and private.drives_trip(trip_id));

create policy "trip_locations: driver, paid passengers or admin read" on public.trip_locations
  for select to authenticated
  using (
    (select private.is_admin())
    or private.drives_trip(trip_id)
    or private.rides_trip(trip_id)
  );

create policy "trip_locations: driver reports during own trip" on public.trip_locations
  for insert to authenticated
  with check (
    exists (
      select 1 from public.trips t
      where t.id = trip_id
        and t.driver_id = (select auth.uid())
        and t.status = 'in_progress'
    )
  );

create policy "trip_share_links: creator or admin reads" on public.trip_share_links
  for select to authenticated
  using (created_by = (select auth.uid()) or (select private.is_admin()));

create policy "sos_alerts: raiser or admin reads" on public.sos_alerts
  for select to authenticated
  using (raised_by = (select auth.uid()) or (select private.is_admin()));

create policy "sos_alerts: anyone signed in can raise" on public.sos_alerts
  for insert to authenticated
  with check (raised_by = (select auth.uid()));

create policy "sos_alerts: admin handles" on public.sos_alerts
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "ratings: rater, ratee or admin reads" on public.ratings
  for select to authenticated
  using (
    rater_id = (select auth.uid())
    or ratee_id = (select auth.uid())
    or (select private.is_admin())
  );

create policy "complaints: raiser or admin reads" on public.complaints
  for select to authenticated
  using (raised_by = (select auth.uid()) or (select private.is_admin()));

create policy "complaints: raise about own booking" on public.complaints
  for insert to authenticated
  with check (
    raised_by = (select auth.uid())
    and (booking_id is null or private.owns_booking(booking_id) or private.drives_booking(booking_id))
  );

create policy "complaints: admin handles" on public.complaints
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "complaint_events: readable with the complaint" on public.complaint_events
  for select to authenticated
  using ((select private.is_admin()) or private.owns_complaint(complaint_id));

create policy "complaint_events: admin adds notes" on public.complaint_events
  for insert to authenticated
  with check ((select private.is_admin()) and actor_id = (select auth.uid()));
