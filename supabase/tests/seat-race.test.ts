/**
 * Rule 5: two people must never be able to book the same seat.
 *
 * Phase 1 has the database's last line of defence: a unique index allowing one
 * active booking per seat. These tests race real concurrent transactions
 * against it. Phase 4 adds the hold function (row locks, all-or-nothing
 * holds, expiry) and its own race tests on top.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { splitPrice } from '../../packages/shared/src/fare.ts';
import { ERR, closeDb, db, pgError, sql } from './support/db.ts';
import {
  createApprovedDriver,
  createTrip,
  createUser,
  createVehicle,
  insertBooking,
  onClient,
  tripSeats,
} from './support/fixtures.ts';

afterAll(closeDb);

const rates = { gstRateBps: 500, commissionBps: 1200 };

async function setupTrip() {
  const driver = await createApprovedDriver();
  const vehicle = await createVehicle(driver);
  const trip = await createTrip(driver, vehicle);
  return { trip, seats: await tripSeats(trip) };
}

function bookingFor(passengerId: string, tripId: string, tripSeatIds: string[]) {
  return {
    passengerId,
    tripId,
    pickupHub: 'haldwani-bus-stand',
    dropHub: 'anand-vihar-isbt',
    seats: tripSeatIds.map((id, i) => ({ tripSeatId: id, name: `Rider ${i + 1}`, price: splitPrice(65_000, rates) })),
  };
}

/** Book in a transaction on its own connection. Resolves 'won' or the Postgres error code. */
async function attempt(passengerId: string, tripId: string, seatIds: string[], start: Promise<void>) {
  const client = await db().connect();
  try {
    await client.query('begin');
    await start;
    await insertBooking(bookingFor(passengerId, tripId, seatIds), onClient(client));
    await client.query('commit');
    return 'won' as const;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    return (error as { code?: string }).code ?? String(error);
  } finally {
    client.release();
  }
}

describe('two passengers race for the same seat', () => {
  it('the second transaction waits for the first, then is refused', async () => {
    const { trip, seats } = await setupTrip();
    const seat = seats[0]!.id;
    const a = await db().connect();
    const b = await db().connect();
    try {
      await a.query('begin');
      await b.query('begin');
      await insertBooking(bookingFor(await createUser(), trip, [seat]), onClient(a));

      // B tries the same seat while A has not committed: it must block, not pass.
      let bSettled = false;
      const bTry = pgError(insertBooking(bookingFor(await createUser(), trip, [seat]), onClient(b))).finally(() => {
        bSettled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(bSettled).toBe(false);

      await a.query('commit');
      const err = await bTry;
      expect(err.code).toBe(ERR.uniqueViolation);
      expect(err.constraint).toBe('booking_seats_one_active_per_seat');
    } finally {
      await b.query('rollback').catch(() => {});
      a.release();
      b.release();
    }
  });

  it('exactly one of eight simultaneous bookings wins, every time', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { trip, seats } = await setupTrip();
      const seat = seats[1]!.id;
      const passengers = await Promise.all(Array.from({ length: 8 }, () => createUser()));

      let go!: () => void;
      const start = new Promise<void>((resolve) => {
        go = resolve;
      });
      const results = Promise.all(passengers.map((p) => attempt(p, trip, [seat], start)));
      go();
      const outcome = await results;

      expect(outcome.filter((r) => r === 'won')).toHaveLength(1);
      expect(outcome.filter((r) => r !== 'won').every((r) => r === ERR.uniqueViolation)).toBe(true);

      const [count] = await sql<{ n: number }>(
        `select count(*) as n from public.booking_seats where trip_seat_id = $1 and status = 'active'`,
        [seat],
      );
      expect(count!.n).toBe(1);
    }
  });

  it('a group booking that overlaps a taken seat fails as a whole', async () => {
    const { trip, seats } = await setupTrip();
    const [s1, s2, s3] = seats.map((s) => s.id);

    await insertBooking(bookingFor(await createUser(), trip, [s2!]));

    const outcome = await attempt(await createUser(), trip, [s1!, s2!, s3!], Promise.resolve());
    expect(outcome).toBe(ERR.uniqueViolation);

    // Seats 1 and 3 were not left half-booked by the failed group.
    const rows = await sql<{ trip_seat_id: string }>(
      `select trip_seat_id from public.booking_seats where trip_id = $1 and status = 'active'`,
      [trip],
    );
    expect(rows.map((r) => r.trip_seat_id)).toEqual([s2]);
  });

  it('different seats on the same trip can be booked at the same time', async () => {
    const { trip, seats } = await setupTrip();
    const passengers = await Promise.all(seats.map(() => createUser()));
    const outcome = await Promise.all(
      seats.map((seat, i) => attempt(passengers[i]!, trip, [seat.id], Promise.resolve())),
    );
    expect(outcome).toEqual(seats.map(() => 'won'));
  });
});
