-- Routo seed data: the Haldwani <-> Delhi launch corridor.
-- Runs on `supabase db reset`. Safe to run again: every statement upserts on a slug.
--
-- BEFORE LAUNCH
--   * Hub coordinates below are approximate (taken to roughly 100 m). Check each
--     pin on a map and correct it in the admin dashboard.
--   * routes.reference_seat_fare_paise is left empty on purpose. It is the
--     "regular fare" a return deal is compared with (rule 7), so it must be a
--     real number an admin has decided on, not a placeholder. Until it is set,
--     no trip on the route can be marked as a return deal.

insert into public.cities (slug, name, state)
values
  ('haldwani', 'Haldwani', 'Uttarakhand'),
  ('kathgodam', 'Kathgodam', 'Uttarakhand'),
  ('rudrapur', 'Rudrapur', 'Uttarakhand'),
  ('delhi', 'Delhi', 'Delhi')
on conflict (slug) do update
  set name = excluded.name, state = excluded.state;

insert into public.hubs (slug, city_id, name, address, landmark, lat, lng)
select h.slug, c.id, h.name, h.address, h.landmark, h.lat, h.lng
from (
  values
    ('haldwani-bus-stand', 'haldwani', 'Haldwani Bus Stand',
      'Roadways Bus Station, Nainital Road, Haldwani', 'Outside the main gate', 29.2183, 79.5130),
    ('kathgodam-railway-station', 'kathgodam', 'Kathgodam Railway Station',
      'Station Road, Kathgodam', 'Station parking', 29.2668, 79.5464),
    ('rudrapur-bus-stand', 'rudrapur', 'Rudrapur Bus Stand',
      'Roadways Bus Station, Nainital Road, Rudrapur', 'Outside the main gate', 28.9750, 79.4000),
    ('anand-vihar-isbt', 'delhi', 'Anand Vihar ISBT',
      'Anand Vihar Inter State Bus Terminal, Delhi', 'Metro station gate side', 28.6469, 77.3161),
    ('kashmere-gate-isbt', 'delhi', 'Kashmere Gate ISBT',
      'Maharana Pratap Inter State Bus Terminal, Kashmere Gate, Delhi', 'Departure block', 28.6676, 77.2285)
) as h (slug, city_slug, name, address, landmark, lat, lng)
join public.cities c on c.slug = h.city_slug
on conflict (slug) do update
  set city_id = excluded.city_id,
      name = excluded.name,
      address = excluded.address,
      landmark = excluded.landmark,
      lat = excluded.lat,
      lng = excluded.lng;

-- One row per direction. About 290 km by road, about six and a half hours.
insert into public.routes (origin_city_id, dest_city_id, distance_km, typical_duration_min)
select o.id, d.id, 290, 390
from (values ('haldwani', 'delhi'), ('delhi', 'haldwani')) as r (origin_slug, dest_slug)
join public.cities o on o.slug = r.origin_slug
join public.cities d on d.slug = r.dest_slug
on conflict (origin_city_id, dest_city_id) do update
  set distance_km = excluded.distance_km,
      typical_duration_min = excluded.typical_duration_min;

-- Which hubs each direction may use, in travel order.
-- offset_minutes: typical minutes after the first pickup.
insert into public.route_hubs (route_id, hub_id, kind, seq, offset_minutes)
select r.id, h.id, x.kind::public.stop_kind, x.seq, x.offset_minutes
from (
  values
    -- Haldwani -> Delhi: down from the hills, into the city.
    ('haldwani', 'delhi', 'kathgodam-railway-station', 'pickup', 1, 0),
    ('haldwani', 'delhi', 'haldwani-bus-stand', 'pickup', 2, 20),
    ('haldwani', 'delhi', 'rudrapur-bus-stand', 'pickup', 3, 75),
    ('haldwani', 'delhi', 'anand-vihar-isbt', 'drop', 1, 360),
    ('haldwani', 'delhi', 'kashmere-gate-isbt', 'drop', 2, 390),
    -- Delhi -> Haldwani.
    ('delhi', 'haldwani', 'kashmere-gate-isbt', 'pickup', 1, 0),
    ('delhi', 'haldwani', 'anand-vihar-isbt', 'pickup', 2, 30),
    ('delhi', 'haldwani', 'rudrapur-bus-stand', 'drop', 1, 315),
    ('delhi', 'haldwani', 'haldwani-bus-stand', 'drop', 2, 370),
    ('delhi', 'haldwani', 'kathgodam-railway-station', 'drop', 3, 390)
) as x (origin_slug, dest_slug, hub_slug, kind, seq, offset_minutes)
join public.cities o on o.slug = x.origin_slug
join public.cities d on d.slug = x.dest_slug
join public.routes r on r.origin_city_id = o.id and r.dest_city_id = d.id
join public.hubs h on h.slug = x.hub_slug
on conflict (route_id, hub_id) do update
  set kind = excluded.kind,
      seq = excluded.seq,
      offset_minutes = excluded.offset_minutes;

-- Where the database asks for SOS texts to be delivered (D82): the send-sms
-- Edge Function, as the local stack's database container reaches it. A hosted
-- project sets its own address (README, "SOS text alerts").
insert into private.sms_dispatch (id, url)
values (true, 'http://kong:8000/functions/v1/send-sms')
on conflict (id) do update set url = excluded.url;
