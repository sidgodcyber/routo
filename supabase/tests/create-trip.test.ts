/**
 * Phase 3: create_trip() and publish_trip(), as Routo Partner calls them.
 * They run as the driver, so every policy and guard still applies; what they
 * add is one transaction for the whole trip and reasons a driver can act on.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERR, anon, as, closeDb, pgError, sql, user } from './support/db.ts';
import {
  addApprovedDoc,
  createApprovedDriver,
  createDraftDriver,
  createVehicle,
  hoursFromNow,
  hubId,
  routeId,
} from './support/fixtures.ts';

afterAll(closeDb);

const RT001 = 'RT001';

let driver: string;
let otherDriver: string;
let suv: string;
let route: string;
let kathgodam: string;
let haldwani: string;
let rudrapur: string;
let anandVihar: string;
let kashmereGate: string;

beforeAll(async () => {
  driver = await createApprovedDriver('Amit Singh');
  otherDriver = await createApprovedDriver('Neha Verma');
  suv = await createVehicle(driver, { layout: 'suv_6_bench' });
  route = await routeId('haldwani-delhi');
  kathgodam = await hubId('kathgodam-railway-station');
  haldwani = await hubId('haldwani-bus-stand');
  rudrapur = await hubId('rudrapur-bus-stand');
  anandVihar = await hubId('anand-vihar-isbt');
  kashmereGate = await hubId('kashmere-gate-isbt');
});

interface TripArgs {
  vehicle?: string;
  route?: string;
  departureAt?: Date;
  basePaise?: number;
  pickups?: string[];
  drops?: string[];
  adjustments?: Record<string, number>;
  returnDeal?: boolean;
  publish?: boolean;
}

function createTrip(c: pg.ClientBase, args: TripArgs = {}) {
  return c
    .query<{ id: string }>(
      `select public.create_trip(
         p_vehicle_id => $1, p_route_id => $2, p_departure_at => $3, p_base_seat_price_paise => $4,
         p_pickup_hub_ids => $5, p_drop_hub_ids => $6, p_seat_adjustments => $7,
         p_is_return_deal => $8, p_publish => $9
       ) as id`,
      [
        args.vehicle ?? suv,
        args.route ?? route,
        args.departureAt ?? hoursFromNow(48),
        args.basePaise ?? 65_000,
        args.pickups ?? [haldwani, rudrapur],
        args.drops ?? [anandVihar],
        JSON.stringify(args.adjustments ?? {}),
        args.returnDeal ?? false,
        args.publish ?? true,
      ],
    )
    .then((r) => r.rows[0]!.id);
}

/** The reason create_trip() gives, as a driver would see it. */
async function refusal(driverId: string, args: TripArgs): Promise<string> {
  const err = await pgError(as(user(driverId), (c) => createTrip(c, args)));
  expect(err.code).toBe(RT001);
  return err.message;
}

describe('create_trip()', () => {
  it('lists a trip with only the chosen hubs, timed from the first pickup', async () => {
    const departure = new Date('2031-03-10T04:30:00Z'); // 10:00 in India
    await as(user(driver), async (c) => {
      const id = await createTrip(c, { departureAt: departure, pickups: [haldwani, rudrapur], drops: [kashmereGate] });

      const trip = await c.query('select status, driver_id, booking_mode from public.trips where id = $1', [id]);
      expect(trip.rows[0]).toEqual({ status: 'scheduled', driver_id: driver, booking_mode: 'seat' });

      const stops = await c.query(
        `select h.slug, s.kind, s.seq, s.scheduled_at from public.trip_stops s
         join public.hubs h on h.id = s.hub_id where s.trip_id = $1 order by s.kind, s.seq`,
        [id],
      );
      // Haldwani is 20 minutes after Kathgodam on the route; Kathgodam was skipped,
      // so Haldwani is the departure and every other stop moves 20 minutes earlier.
      expect(stops.rows.map((s) => [s.slug, s.kind, s.seq, (s.scheduled_at as Date).toISOString()])).toEqual([
        ['haldwani-bus-stand', 'pickup', 1, '2031-03-10T04:30:00.000Z'],
        ['rudrapur-bus-stand', 'pickup', 2, '2031-03-10T05:25:00.000Z'],
        ['kashmere-gate-isbt', 'drop', 1, '2031-03-10T10:40:00.000Z'],
      ]);
    });
  });

  it('prices each seat from the base price and its adjustment (rule 6)', async () => {
    await as(user(driver), async (c) => {
      const id = await createTrip(c, {
        basePaise: 65_000,
        adjustments: { '1A': 5_000, '3A': -10_000, '3C': -10_000 },
      });
      const { rows } = await c.query(
        'select seat_code, price_paise from public.trip_seats where trip_id = $1 order by seat_no',
        [id],
      );
      expect(rows).toEqual([
        { seat_code: '1A', price_paise: 70_000 },
        { seat_code: '2A', price_paise: 65_000 },
        { seat_code: '2B', price_paise: 65_000 },
        { seat_code: '2C', price_paise: 65_000 },
        { seat_code: '3A', price_paise: 55_000 },
        { seat_code: '3C', price_paise: 55_000 },
      ]);
    });
  });

  it('can save a draft, which publish_trip() later lists', async () => {
    await as(user(driver), async (c) => {
      const id = await createTrip(c, { publish: false });
      expect((await c.query('select status from public.trips where id = $1', [id])).rows[0].status).toBe('draft');
      await c.query('select public.publish_trip($1)', [id]);
      expect((await c.query('select status from public.trips where id = $1', [id])).rows[0].status).toBe('scheduled');
    });
  });

  it('leaves nothing behind when it refuses', async () => {
    const before = await sql<{ n: number }>('select count(*)::int as n from public.trips where driver_id = $1', [driver]);
    await refusal(driver, { adjustments: { '4A': 100 } });
    const after = await sql<{ n: number }>('select count(*)::int as n from public.trips where driver_id = $1', [driver]);
    expect(after[0]!.n).toBe(before[0]!.n);
  });

  it('cannot be called without signing in', async () => {
    const err = await pgError(as(anon, (c) => createTrip(c)));
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });
});

describe('create_trip() says why it refuses', () => {
  it('a driver whose KYC is not approved', async () => {
    const newcomer = await createDraftDriver('Rohit Sharma');
    expect(await refusal(newcomer, {})).toBe('Your verification is not approved yet, so you cannot list trips.');
  });

  it('someone else\'s vehicle', async () => {
    expect(await refusal(otherDriver, {})).toBe('Choose one of your own vehicles.');
  });

  it('a vehicle still under review', async () => {
    const pending = await createVehicle(driver, { approve: false });
    expect(await refusal(driver, { vehicle: pending })).toBe('This vehicle is not approved yet.');
  });

  it('a tempo traveller (rule 2: whole vehicle only, not sold in the MVP)', async () => {
    const tempo = await createVehicle(driver, { layout: 'tempo_12' });
    expect(await refusal(driver, { vehicle: tempo })).toBe(
      'Tempo travellers cannot be listed yet. Choose a vehicle with up to 6 passenger seats.',
    );
  });

  it('a departure in the past, or too soon to take bookings', async () => {
    expect(await refusal(driver, { departureAt: hoursFromNow(-1) })).toBe('That departure time has already passed.');
    expect(await refusal(driver, { departureAt: hoursFromNow(0.5) })).toBe(
      'Bookings close 60 minutes before departure, so choose a later time.',
    );
  });

  it('a hub that is not on the route, or in the wrong role', async () => {
    expect(await refusal(driver, { pickups: [anandVihar] })).toBe('Pickups and drops must be hubs on this route.');
    expect(await refusal(driver, { pickups: [] })).toBe('Choose at least one pickup hub and one drop hub.');
    expect(await refusal(driver, { pickups: [kathgodam], drops: [] })).toBe('Choose at least one pickup hub and one drop hub.');
  });

  it('a seat the vehicle does not have, or a seat priced at nothing', async () => {
    expect(await refusal(driver, { adjustments: { '3B': 100 } })).toBe('This vehicle has no seat 3B.');
    expect(await refusal(driver, { adjustments: { '1A': -65_000 } })).toBe(
      'Every seat must cost more than ₹0 after its adjustment.',
    );
    expect(await refusal(driver, { basePaise: 0 })).toBe('Enter a seat price.');
  });

  it('a document that lapses before the travel date', async () => {
    const lapsing = await createApprovedDriver('Suresh Rawat');
    const car = await createVehicle(lapsing, { approve: false });
    for (const doc of ['vehicle_rc', 'permit']) await addApprovedDoc(lapsing, doc, car);
    await addApprovedDoc(lapsing, 'insurance', car, '2031-01-31');
    await sql(`update public.vehicles set status = 'approved' where id = $1`, [car]);

    const err = await pgError(
      as(user(lapsing), (c) => createTrip(c, { vehicle: car, departureAt: new Date('2031-02-15T04:30:00Z') })),
    );
    expect(err.message).toBe('These documents are not valid on the travel date: Insurance. Upload current ones in Documents.');
  });

  it('a return deal without a regular fare to compare with (rule 7)', async () => {
    expect(await refusal(driver, { returnDeal: true })).toBe('Return deals are not available on this route yet.');
  });

  it('a return deal that is not cheaper than the regular fare', async () => {
    await sql('update public.routes set reference_seat_fare_paise = 70000 where id = $1', [route]);
    try {
      expect(await refusal(driver, { returnDeal: true, basePaise: 75_000 })).toBe(
        'A return deal must be cheaper than the regular fare of ₹700.',
      );
      const id = await as(user(driver), (c) => createTrip(c, { returnDeal: true, basePaise: 60_000 }));
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    } finally {
      await sql('update public.routes set reference_seat_fare_paise = null where id = $1', [route]);
    }
  });
});

describe('publish_trip()', () => {
  it('only publishes the caller\'s own draft', async () => {
    const draft = await as(user(driver), (c) => createTrip(c, { publish: false }), { commit: true });
    const err = await pgError(as(user(otherDriver), (c) => c.query('select public.publish_trip($1)', [draft])));
    expect(err.code).toBe(RT001);
    expect(err.message).toBe('This trip is not one of yours.');

    await as(user(driver), (c) => c.query('select public.publish_trip($1)', [draft]), { commit: true });
    const again = await pgError(as(user(driver), (c) => c.query('select public.publish_trip($1)', [draft])));
    expect(again.message).toBe('Only a draft can be published.');
  });
});
