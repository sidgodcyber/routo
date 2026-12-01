import { afterAll, describe, expect, it } from 'vitest';
import { DB_ENUMS } from '../../packages/shared/src/enums.ts';
import { DEFAULT_PLATFORM_SETTINGS, platformSettingsFromRow } from '../../packages/shared/src/settings.ts';
import { closeDb, sql } from './support/db.ts';

afterAll(closeDb);

describe('schema', () => {
  it('has row level security on every table in public', async () => {
    const rows = await sql<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
       order by c.relname`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(35);
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
  });

  it('gives app clients no write access to seats, bookings, payments, refunds or the ledger beyond what is listed', async () => {
    const rows = await sql<{ table_name: string; grantee: string; privilege_type: string }>(
      `select table_name, grantee, privilege_type
       from information_schema.role_table_grants
       where table_schema = 'public'
         and grantee in ('anon', 'authenticated')
         and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
         and table_name in (
           'bookings', 'booking_legs', 'booking_seats', 'payments', 'refunds', 'payment_events',
           'ledger_entries', 'payouts', 'payout_items', 'trip_manifests', 'trip_share_links',
           'ratings', 'settings_history'
         )`,
    );
    expect(rows).toEqual([]);
  });

  it('gives anon no access to private tables', async () => {
    const rows = await sql<{ table_name: string }>(
      `select distinct table_name from information_schema.role_table_grants
       where table_schema = 'public' and grantee = 'anon'
       order by table_name`,
    );
    // Drivers and vehicles are read through search_trips() and trip_listing() (D33).
    expect(rows.map((r) => r.table_name)).toEqual([
      'cities',
      'hubs',
      'platform_settings',
      'route_hubs',
      'routes',
      'seat_layout_neighbours',
      'seat_layout_seats',
      'seat_layouts',
      'trip_stops',
      'trips',
    ]);
  });

  it('shows anon every seat column except the booking that holds it', async () => {
    const rows = await sql<{ column_name: string }>(
      `select column_name from information_schema.column_privileges
       where table_schema = 'public' and table_name = 'trip_seats' and grantee = 'anon' and privilege_type = 'SELECT'
       order by column_name`,
    );
    const columns = rows.map((r) => r.column_name);
    expect(columns).toContain('status');
    expect(columns).toContain('price_paise');
    expect(columns).not.toContain('booking_id');
  });

  it('keeps the shared enum lists in step with the database', async () => {
    const rows = await sql<{ name: string; labels: string[] }>(
      `select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder)::text[] as labels
       from pg_type t
       join pg_enum e on e.enumtypid = t.oid
       join pg_namespace n on n.oid = t.typnamespace
       where n.nspname = 'public'
       group by t.typname`,
    );
    const fromDb = Object.fromEntries(rows.map((r) => [r.name, r.labels]));
    expect(fromDb).toEqual(Object.fromEntries(Object.entries(DB_ENUMS).map(([k, v]) => [k, [...v]])));
  });

  it('starts with the agreed default settings', async () => {
    const [row] = await sql('select * from public.platform_settings');
    expect(platformSettingsFromRow(row)).toEqual(DEFAULT_PLATFORM_SETTINGS);
  });
});

describe('seed: the Haldwani <-> Delhi corridor', () => {
  it('has the launch hubs', async () => {
    const rows = await sql<{ slug: string }>('select slug from public.hubs order by slug');
    expect(rows.map((r) => r.slug)).toEqual([
      'anand-vihar-isbt',
      'haldwani-bus-stand',
      'kashmere-gate-isbt',
      'kathgodam-railway-station',
      'rudrapur-bus-stand',
    ]);
  });

  it('has both directions, with pickups and drops in travel order', async () => {
    const rows = await sql<{ route: string; kind: string; hubs: string[] }>(
      `select o.slug || '-' || d.slug as route, rh.kind::text as kind,
              array_agg(h.slug order by rh.seq)::text[] as hubs
       from public.route_hubs rh
       join public.routes r on r.id = rh.route_id
       join public.cities o on o.id = r.origin_city_id
       join public.cities d on d.id = r.dest_city_id
       join public.hubs h on h.id = rh.hub_id
       group by 1, 2
       order by 1, 2`,
    );
    expect(rows).toEqual([
      { route: 'delhi-haldwani', kind: 'drop', hubs: ['rudrapur-bus-stand', 'haldwani-bus-stand', 'kathgodam-railway-station'] },
      { route: 'delhi-haldwani', kind: 'pickup', hubs: ['kashmere-gate-isbt', 'anand-vihar-isbt'] },
      { route: 'haldwani-delhi', kind: 'drop', hubs: ['anand-vihar-isbt', 'kashmere-gate-isbt'] },
      { route: 'haldwani-delhi', kind: 'pickup', hubs: ['kathgodam-railway-station', 'haldwani-bus-stand', 'rudrapur-bus-stand'] },
    ]);
  });

  it('leaves the reference fare for an admin to set', async () => {
    const rows = await sql<{ reference_seat_fare_paise: number | null }>(
      'select reference_seat_fare_paise from public.routes',
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.reference_seat_fare_paise === null)).toBe(true);
  });

  it('ships seat layouts with at most 6 seats, and none for the tempo traveller', async () => {
    const rows = await sql<{ code: string; passenger_seat_count: number; seats: number }>(
      `select l.code, l.passenger_seat_count, count(s.seat_no)::int as seats
       from public.seat_layouts l left join public.seat_layout_seats s on s.layout_id = l.id
       group by l.code, l.passenger_seat_count order by l.code`,
    );
    expect(rows).toEqual([
      { code: 'sedan_4', passenger_seat_count: 4, seats: 4 },
      { code: 'suv_6_bench', passenger_seat_count: 6, seats: 6 },
      { code: 'suv_6_captain', passenger_seat_count: 6, seats: 6 },
      { code: 'tempo_12', passenger_seat_count: 12, seats: 0 },
    ]);
  });
});
