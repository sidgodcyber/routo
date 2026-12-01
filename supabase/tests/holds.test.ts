/**
 * Phase 4: holding seats (rule 5, D17, D64) and women-only neighbours (D28, D65).
 *
 * Passengers take seats only through hold_seats(). It locks the trip's seats
 * in a fixed order, holds every requested seat or none, and the hold lapses
 * after the configured minutes. These tests call it exactly as the app does,
 * as the signed-in passenger, including real concurrent races.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { splitPrice } from '../../packages/shared/src/fare.ts';
import { ERR, anon, as, closeDb, pgError, sql, user } from './support/db.ts';
import {
  type LayoutCode,
  createApprovedDriver,
  createTrip,
  createUser,
  createVehicle,
  hoursFromNow,
  tripSeats,
  tripStop,
} from './support/fixtures.ts';

afterAll(closeDb);

const RT = 'RT001';

interface Passenger {
  seat: string;
  name?: string;
  gender?: 'female' | 'male' | 'other' | 'undisclosed';
  womenOnly?: boolean;
}

async function setup(layout: LayoutCode = 'suv_6_bench', options: { departureAt?: Date; publish?: boolean } = {}) {
  const driver = await createApprovedDriver();
  const vehicle = await createVehicle(driver, { layout });
  const trip = await createTrip(driver, vehicle, options);
  const seats = await tripSeats(trip);
  const seatId = (code: string) => seats.find((s) => s.seat_code === code)!.id;
  const pickup = await tripStop(trip, 'haldwani-bus-stand');
  const drop = await tripStop(trip, 'anand-vihar-isbt');
  return { driver, vehicle, trip, seats, seatId, pickup, drop };
}

type Setup = Awaited<ReturnType<typeof setup>>;

function body(t: Setup, passengers: Passenger[]) {
  return JSON.stringify(
    passengers.map((p) => ({
      seat_id: t.seatId(p.seat),
      name: p.name ?? 'Asha Rawat',
      gender: p.gender ?? 'female',
      women_only_adjacent: p.womenOnly ?? false,
    })),
  );
}

async function hold(userId: string, t: Setup, passengers: Passenger[], stops = { pickup: t.pickup, drop: t.drop }) {
  return as(
    user(userId),
    async (c) => {
      const { rows } = await c.query<{ id: string }>('select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
        t.trip,
        stops.pickup,
        stops.drop,
        body(t, passengers),
      ]);
      return rows[0]!.id;
    },
    { commit: true },
  );
}

async function seatMap(userId: string | null, trip: string) {
  const actor = userId === null ? anon : user(userId);
  return as(actor, async (c) => {
    const { rows } = await c.query<{ seat_code: string; state: string; women_only: boolean }>(
      'select seat_code, state, women_only from public.trip_seat_map($1)',
      [trip],
    );
    return Object.fromEntries(rows.map((r) => [r.seat_code, r.women_only ? `${r.state}:women-only` : r.state]));
  });
}

async function refusal(promise: Promise<unknown>) {
  const err = await pgError(promise);
  return { code: err.code, message: err.message };
}

/** Makes a booking's hold lapse, as if its minutes had passed. */
async function lapse(bookingId: string) {
  await sql(`update public.bookings set hold_expires_at = now() - interval '1 second' where id = $1`, [bookingId]);
  await sql(`update public.trip_seats set held_until = now() - interval '1 second' where booking_id = $1`, [bookingId]);
}

describe('holding seats', () => {
  it('holds the chosen seats for the configured minutes, priced seat by seat', async () => {
    const t = await setup();
    const passenger = await createUser('Neha Joshi');
    const id = await hold(passenger, t, [{ seat: '2A' }, { seat: '2B', name: 'Ravi Joshi', gender: 'male' }]);

    const [booking] = await sql<Record<string, unknown>>(
      `select status, passenger_id, total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise,
              gst_rate_bps, commission_bps,
              round(extract(epoch from hold_expires_at - now()) / 60) as minutes_left
       from public.bookings where id = $1`,
      [id],
    );
    const seat = splitPrice(65_000, { gstRateBps: 500, commissionBps: 1200 });
    expect(booking).toEqual({
      status: 'pending_payment',
      passenger_id: passenger,
      total_paise: 130_000,
      fare_paise: seat.farePaise * 2,
      gst_paise: seat.gstPaise * 2,
      commission_paise: seat.commissionPaise * 2,
      driver_net_paise: seat.driverNetPaise * 2,
      gst_rate_bps: 500,
      commission_bps: 1200,
      minutes_left: '8',
    });

    const seats = await sql<{ seat_code: string; passenger_name: string; status: string }>(
      `select ts.seat_code, bs.passenger_name, bs.status
       from public.booking_seats bs join public.trip_seats ts on ts.id = bs.trip_seat_id
       where bs.trip_id = $1 order by ts.seat_no`,
      [t.trip],
    );
    expect(seats).toEqual([
      { seat_code: '2A', passenger_name: 'Asha Rawat', status: 'active' },
      { seat_code: '2B', passenger_name: 'Ravi Joshi', status: 'active' },
    ]);

    const held = await sql<{ seat_code: string; status: string; booking_id: string }>(
      `select seat_code, status, booking_id from public.trip_seats where trip_id = $1 and status = 'held' order by seat_no`,
      [t.trip],
    );
    expect(held).toEqual([
      { seat_code: '2A', status: 'held', booking_id: id },
      { seat_code: '2B', status: 'held', booking_id: id },
    ]);
  });

  it('shows the hold on the seat map: "yours" to the holder, taken to everyone else', async () => {
    const t = await setup();
    const passenger = await createUser();
    await hold(passenger, t, [{ seat: '1A' }]);

    expect((await seatMap(passenger, t.trip))['1A']).toBe('yours');
    expect((await seatMap(await createUser(), t.trip))['1A']).toBe('taken');
    expect(await seatMap(null, t.trip)).toEqual({
      '1A': 'taken',
      '2A': 'available',
      '2B': 'available',
      '2C': 'available',
      '3A': 'available',
      '3C': 'available',
    });
  });

  it('refuses a seat someone else holds, naming it', async () => {
    const t = await setup();
    await hold(await createUser(), t, [{ seat: '2B' }]);
    expect(await refusal(hold(await createUser(), t, [{ seat: '2B' }]))).toEqual({
      code: RT,
      message: 'Seat 2B was just taken by someone else. Choose another seat.',
    });
  });

  it('holds every seat or none', async () => {
    const t = await setup();
    await hold(await createUser(), t, [{ seat: '2B' }]);
    const late = await createUser();
    expect((await refusal(hold(late, t, [{ seat: '2A' }, { seat: '2B' }, { seat: '2C' }]))).message).toBe(
      'Seat 2B was just taken by someone else. Choose another seat.',
    );
    const map = await seatMap(late, t.trip);
    expect([map['2A'], map['2C']]).toEqual(['available', 'available']);
    expect(await sql('select 1 from public.bookings where passenger_id = $1', [late])).toHaveLength(0);
  });

  it('frees the seats of a lapsed hold, and the next passenger can take them', async () => {
    const t = await setup();
    const first = await createUser();
    const lapsed = await hold(first, t, [{ seat: '2A' }]);
    await lapse(lapsed);

    expect((await seatMap(null, t.trip))['2A']).toBe('available');
    await hold(await createUser(), t, [{ seat: '2A' }]);

    const [old] = await sql<{ status: string }>('select status from public.bookings where id = $1', [lapsed]);
    expect(old!.status).toBe('expired');
    const seats = await sql<{ status: string }>(
      `select bs.status from public.booking_seats bs join public.booking_legs l on l.id = bs.booking_leg_id
       where l.booking_id = $1`,
      [lapsed],
    );
    expect(seats).toEqual([{ status: 'released' }]);
  });

  it('lets the passenger release their hold, and nobody else', async () => {
    const t = await setup();
    const passenger = await createUser();
    const id = await hold(passenger, t, [{ seat: '2C' }]);

    const stranger = await createUser();
    expect(await refusal(as(user(stranger), (c) => c.query('select public.release_hold($1)', [id])))).toEqual({
      code: RT,
      message: 'This booking is not one of yours.',
    });

    await as(user(passenger), (c) => c.query('select public.release_hold($1)', [id]), { commit: true });
    const [booking] = await sql<{ status: string; cancelled_by: string }>(
      'select status, cancelled_by from public.bookings where id = $1',
      [id],
    );
    expect(booking).toEqual({ status: 'cancelled', cancelled_by: 'passenger' });
    expect((await seatMap(null, t.trip))['2C']).toBe('available');
  });

  it('replaces the passenger\'s earlier hold on the same trip', async () => {
    const t = await setup();
    const passenger = await createUser();
    const first = await hold(passenger, t, [{ seat: '2A' }]);
    await hold(passenger, t, [{ seat: '3A' }]);

    const [old] = await sql<{ status: string }>('select status from public.bookings where id = $1', [first]);
    expect(old!.status).toBe('cancelled');
    const map = await seatMap(passenger, t.trip);
    expect([map['2A'], map['3A']]).toEqual(['available', 'yours']);
  });

  it('keeps holds out of the driver\'s hands: a held seat cannot be repriced or blocked', async () => {
    const t = await setup();
    await hold(await createUser(), t, [{ seat: '2A' }]);
    const err = await pgError(
      as(user(t.driver), (c) => c.query(`update public.trip_seats set status = 'blocked' where id = $1`, [t.seatId('2A')])),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });
});

describe('what hold_seats() refuses', () => {
  it('visitors without an account', async () => {
    const t = await setup();
    const err = await pgError(
      as(anon, (c) =>
        c.query('select public.hold_seats($1, $2, $3, $4::jsonb)', [t.trip, t.pickup, t.drop, body(t, [{ seat: '2A' }])]),
      ),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('the driver\'s own trip', async () => {
    const t = await setup();
    expect(await refusal(hold(t.driver, t, [{ seat: '2A' }]))).toEqual({
      code: RT,
      message: 'You cannot hold seats on your own trip.',
    });
  });

  it('a draft trip, and a trip whose bookings have closed', async () => {
    const draft = await setup('suv_6_bench', { publish: false });
    expect((await refusal(hold(await createUser(), draft, [{ seat: '2A' }]))).message).toBe('This trip is not available.');

    const closing = await setup();
    await sql('update public.trips set departure_at = $2 where id = $1', [closing.trip, hoursFromNow(0.5)]);
    expect((await refusal(hold(await createUser(), closing, [{ seat: '2A' }]))).message).toBe(
      'Bookings for this trip have closed.',
    );
  });

  it('stops that are not this trip\'s pickup and drop, or in the wrong order', async () => {
    const t = await setup();
    const passenger = await createUser();
    expect((await refusal(hold(passenger, t, [{ seat: '2A' }], { pickup: t.drop, drop: t.pickup }))).message).toBe(
      'Choose a pickup and a drop point on this trip.',
    );
    const other = await setup();
    expect((await refusal(hold(passenger, t, [{ seat: '2A' }], { pickup: other.pickup, drop: t.drop }))).message).toBe(
      'Choose a pickup and a drop point on this trip.',
    );
  });

  it('a blocked seat, a seat of another trip, and the same seat twice', async () => {
    const t = await setup();
    await sql(`update public.trip_seats set status = 'blocked' where id = $1`, [t.seatId('3C')]);
    const passenger = await createUser();
    expect((await refusal(hold(passenger, t, [{ seat: '3C' }]))).message).toBe(
      'Seat 3C is not for sale on this trip. Choose another seat.',
    );
    expect((await refusal(hold(passenger, t, [{ seat: '2A' }, { seat: '2A' }]))).message).toBe(
      'Each passenger needs a seat of their own.',
    );

    const other = await setup();
    const err = await refusal(
      as(user(passenger), (c) =>
        c.query('select public.hold_seats($1, $2, $3, $4::jsonb)', [t.trip, t.pickup, t.drop, body(other, [{ seat: '2A' }])]),
      ),
    );
    expect(err.message).toBe('Choose seats on this trip.');
  });

  it('a missing name, and women-only neighbours for someone who is not a woman', async () => {
    const t = await setup();
    const passenger = await createUser();
    expect((await refusal(hold(passenger, t, [{ seat: '2A', name: ' A ' }]))).message).toBe("Enter each passenger's name.");
    expect((await refusal(hold(passenger, t, [{ seat: '2A', gender: 'male', womenOnly: true }]))).message).toBe(
      'Only a woman passenger can ask for women-only neighbours.',
    );
  });
});

describe('women-only neighbours (D65)', () => {
  it('keeps the seats beside a woman who asked for it for women, and shows them on the map', async () => {
    const t = await setup();
    await hold(await createUser(), t, [{ seat: '2B', womenOnly: true }]);

    expect(await seatMap(null, t.trip)).toMatchObject({
      '2A': 'available:women-only',
      '2C': 'available:women-only',
      '3A': 'available',
      '1A': 'available',
    });
    expect((await refusal(hold(await createUser(), t, [{ seat: '2A', name: 'Arjun Negi', gender: 'male' }]))).message).toBe(
      'Seat 2A is next to a woman who asked for women-only neighbours. Choose another seat.',
    );
    await hold(await createUser(), t, [{ seat: '2C', gender: 'female' }]);
    await hold(await createUser(), t, [{ seat: '3A', name: 'Arjun Negi', gender: 'male' }]);
  });

  it('refuses a woman who asked for it a seat beside someone who is not a woman', async () => {
    const t = await setup();
    await hold(await createUser(), t, [{ seat: '2A', name: 'Arjun Negi', gender: 'male' }]);
    expect((await refusal(hold(await createUser(), t, [{ seat: '2B', womenOnly: true }]))).message).toBe(
      'Seat 2B is next to a passenger who is not a woman. Choose another seat, or turn off women-only neighbours.',
    );
  });

  it('follows the layout: captain seats have an aisle between them, a bench third row does not', async () => {
    const captain = await setup('suv_6_captain');
    await hold(await createUser(), captain, [{ seat: '2A', womenOnly: true }]);
    await hold(await createUser(), captain, [{ seat: '2C', name: 'Arjun Negi', gender: 'male' }]);

    const bench = await setup('suv_6_bench');
    await hold(await createUser(), bench, [{ seat: '3A', womenOnly: true }]);
    expect((await refusal(hold(await createUser(), bench, [{ seat: '3C', name: 'Arjun Negi', gender: 'male' }]))).message).toBe(
      'Seat 3C is next to a woman who asked for women-only neighbours. Choose another seat.',
    );
  });

  it('lets a woman travel beside her own companions in the same booking', async () => {
    const t = await setup();
    await hold(await createUser(), t, [
      { seat: '2A', womenOnly: true },
      { seat: '2B', name: 'Ravi Joshi', gender: 'male' },
    ]);
  });

  it('stops applying once her hold lapses', async () => {
    const t = await setup();
    const id = await hold(await createUser(), t, [{ seat: '2B', womenOnly: true }]);
    await lapse(id);
    await hold(await createUser(), t, [{ seat: '2A', name: 'Arjun Negi', gender: 'male' }]);
  });
});

describe('two passengers race for the same seat (rule 5, D17)', () => {
  it('exactly one of eight wins, every time', async () => {
    for (let round = 0; round < 5; round += 1) {
      const t = await setup();
      const racers = await Promise.all(Array.from({ length: 8 }, () => createUser()));
      const results = await Promise.allSettled(racers.map((r) => hold(r, t, [{ seat: '2B' }])));

      const won = results.filter((r) => r.status === 'fulfilled');
      expect(won, `round ${round}`).toHaveLength(1);
      for (const r of results) {
        if (r.status === 'rejected') {
          expect((r.reason as { code: string }).code).toBe(RT);
          expect((r.reason as Error).message).toBe('Seat 2B was just taken by someone else. Choose another seat.');
        }
      }
      const active = await sql('select 1 from public.booking_seats where trip_seat_id = $1 and status = $2', [
        t.seatId('2B'),
        'active',
      ]);
      expect(active).toHaveLength(1);
    }
  });

  it('overlapping group holds never share a seat and never deadlock', async () => {
    for (let round = 0; round < 5; round += 1) {
      const t = await setup();
      const groups: Passenger[][] = [
        [{ seat: '2A' }, { seat: '2B' }],
        [{ seat: '2C' }, { seat: '2B' }],
        [{ seat: '3A' }, { seat: '2C' }],
        [{ seat: '2A' }, { seat: '3A' }],
      ];
      const results = await Promise.allSettled(groups.map(async (g) => hold(await createUser(), t, g)));

      for (const r of results) {
        if (r.status === 'rejected') expect((r.reason as { code: string }).code, `round ${round}`).toBe(RT);
      }
      expect(results.some((r) => r.status === 'fulfilled')).toBe(true);

      // Every held seat belongs to exactly one booking, and each winner holds all of its seats.
      const rows = await sql<{ booking_id: string; seats: number }>(
        `select l.booking_id, count(*)::int as seats
         from public.booking_seats bs join public.booking_legs l on l.id = bs.booking_leg_id
         where bs.trip_id = $1 and bs.status = 'active' group by l.booking_id`,
        [t.trip],
      );
      expect(rows.every((r) => r.seats === 2)).toBe(true);
      expect(rows).toHaveLength(results.filter((r) => r.status === 'fulfilled').length);
    }
  });
});

describe('registration numbers (D33)', () => {
  it('are hidden from search, the seat map and the tables until the passenger has paid', async () => {
    const t = await setup();
    const passenger = await createUser();

    expect((await pgError(as(anon, (c) => c.query('select registration_number from public.vehicles')))).code).toBe(
      ERR.insufficientPrivilege,
    );
    await as(user(passenger), async (c) => {
      expect((await c.query('select 1 from public.vehicles where id = $1', [t.vehicle])).rowCount).toBe(0);
      expect((await c.query('select 1 from public.drivers where user_id = $1', [t.driver])).rowCount).toBe(0);
    });

    const listing = async () =>
      as(user(passenger), async (c) => {
        const { rows } = await c.query<{ vehicle_model: string; driver_name: string; registration_number: string | null }>(
          'select vehicle_model, driver_name, registration_number from public.trip_listing($1)',
          [t.trip],
        );
        return rows[0];
      });

    const id = await hold(passenger, t, [{ seat: '2A' }]);
    expect(await listing()).toEqual({ vehicle_model: 'Innova Crysta', driver_name: 'Test Driver', registration_number: null });

    // Payment arrives in Phase 5; here the booking is confirmed by hand.
    await sql(`update public.bookings set status = 'confirmed', confirmed_at = now() where id = $1`, [id]);
    const [vehicle] = await sql<{ registration_number: string }>('select registration_number from public.vehicles where id = $1', [
      t.vehicle,
    ]);
    expect((await listing())!.registration_number).toBe(vehicle!.registration_number);
  });

  it('hide which booking holds a seat', async () => {
    const t = await setup();
    const err = await pgError(as(anon, (c) => c.query('select booking_id from public.trip_seats where trip_id = $1', [t.trip])));
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });
});

describe('the database\'s fare split', () => {
  it('matches splitPrice() in packages/shared to the paisa', async () => {
    const prices = [1, 2, 99, 100, 101, 105, 50_000, 54_999, 65_000, 69_999, 70_001, 1_000_000];
    for (let i = 0; i < 60; i += 1) prices.push(1 + Math.floor(Math.random() * 2_000_000));
    for (const [gstRateBps, commissionBps] of [
      [500, 1200],
      [0, 0],
      [1200, 2000],
      [1800, 750],
    ] as const) {
      const rows = await sql<{ price: number; fare_paise: number; gst_paise: number; commission_paise: number }>(
        `select p as price, s.fare_paise, s.gst_paise, s.commission_paise
         from unnest($1::int[]) as p cross join lateral private.split_price(p, $2, $3) s`,
        [prices, gstRateBps, commissionBps],
      );
      for (const row of rows) {
        const expected = splitPrice(row.price, { gstRateBps, commissionBps });
        expect([row.fare_paise, row.gst_paise, row.commission_paise], `${row.price} at ${gstRateBps}/${commissionBps}`).toEqual([
          expected.farePaise,
          expected.gstPaise,
          expected.commissionPaise,
        ]);
      }
    }
  });
});
