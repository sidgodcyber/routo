/**
 * Chain Ride bookings, after the fix: a claim opens only when every hop has a
 * driver, booking takes seats atomically and leaves a real booking row, a
 * retried tap is idempotent, and cancelling gives the seats back.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { as, closeDb, db, pgError, sql, user } from './support/db.ts';
import { createApprovedDriver, createUser, hubId } from './support/fixtures.ts';

afterAll(closeDb);

const RT = 'RT001';

interface Booked {
  booking_id: string;
  booking_code: string;
  total_paise: number;
  fare_paise: number;
  segment_count: number;
}

interface Quote {
  covered: boolean;
  fare_paise: number;
  seats_available: number;
  segment_ids: string[];
}

async function points() {
  return {
    origin: await hubId('haldwani-bus-stand'),
    middle: await hubId('rudrapur-bus-stand'),
    secondMiddle: await hubId('kathgodam-railway-station'),
    destination: await hubId('anand-vihar-isbt'),
  };
}

async function createClaim(
  passengerId: string,
  waypoints: string[] = [],
  baseFarePaise = 90_000,
): Promise<string> {
  const ends = await points();
  return as(
    user(passengerId),
    async (client) => {
      const { rows } = await client.query<{ id: string }>(
        'select public.chain_create_claim($1::uuid, $2::uuid, $3::jsonb, $4::integer, $5::integer) as id',
        [ends.origin, ends.destination, JSON.stringify(waypoints), baseFarePaise, 250],
      );
      return rows[0]!.id;
    },
    { commit: true },
  );
}

async function accept(driverId: string, claimId: string, start: number, end: number, seats = 2) {
  return as(
    user(driverId),
    async (client) => {
      const { rows } = await client.query<{ segment_id: string; price_paise: number; claim_active: boolean }>(
        'select * from public.chain_accept_segment($1::uuid, $2::smallint, $3::smallint, $4::smallint)',
        [claimId, start, end, seats],
      );
      return rows[0]!;
    },
    { commit: true },
  );
}

async function book(
  passengerId: string,
  claimId: string,
  alightSeq = 2,
  passengerCount = 1,
  idempotencyKey: string | null = null,
): Promise<Booked> {
  return as(
    user(passengerId),
    async (client) => {
      const { rows } = await client.query<Booked>(
        'select * from public.chain_book_ride($1::uuid, $2::smallint, $3::smallint, $4::text)',
        [claimId, alightSeq, passengerCount, idempotencyKey],
      );
      return rows[0]!;
    },
    { commit: true },
  );
}

async function quote(passengerId: string, claimId: string, alightSeq = 2, passengerCount = 1): Promise<Quote> {
  return as(user(passengerId), async (client) => {
    const { rows } = await client.query<Quote>(
      'select * from public.chain_quote($1::uuid, $2::smallint, $3::smallint)',
      [claimId, alightSeq, passengerCount],
    );
    return rows[0]!;
  });
}

async function claimStatus(claimId: string): Promise<string> {
  const [row] = await sql<{ status: string }>('select status from public.route_claims where id = $1', [claimId]);
  return row!.status;
}

async function segmentSeats(claimId: string): Promise<number[]> {
  const rows = await sql<{ seats_available: number }>(
    'select seats_available from public.route_claim_segments where claim_id = $1 order by start_seq, id',
    [claimId],
  );
  return rows.map((row) => row.seats_available);
}

/** Book in a transaction of its own, so two can race. */
async function attemptBook(passengerId: string, claimId: string, start: Promise<void>) {
  const client = await db().connect();
  try {
    await client.query('begin');
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ role: 'authenticated', sub: passengerId }),
    ]);
    await client.query('set local role authenticated');
    await start;
    const { rows } = await client.query<Booked>(
      'select * from public.chain_book_ride($1::uuid, $2::smallint, $3::smallint, $4::text)',
      [claimId, 2, 1, null],
    );
    await client.query('commit');
    return { won: true as const, booking: rows[0]! };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    return { won: false as const, code: (error as { code?: string }).code ?? String(error) };
  } finally {
    client.release();
  }
}

async function fullRoute(passengerId: string, driverA: string, driverB: string) {
  const ends = await points();
  const claim = await createClaim(passengerId, [ends.middle]);
  const first = await accept(driverA, claim, 0, 1, 2);
  const second = await accept(driverB, claim, 1, 2, 2);
  return { claim, first, second };
}

describe('chain rides', () => {
  it('opens a claim only when every hop has a driver', async () => {
    const passenger = await createUser('Chain Passenger');
    const driverA = await createApprovedDriver('Chain Driver A');
    const driverB = await createApprovedDriver('Chain Driver B');
    const ends = await points();
    const claim = await createClaim(passenger, [ends.middle]);

    const first = await accept(driverA, claim, 0, 1);
    expect(first.claim_active).toBe(false);
    expect(await claimStatus(claim)).toBe('pending');

    const second = await accept(driverB, claim, 1, 2);
    expect(second.claim_active).toBe(true);
    expect(await claimStatus(claim)).toBe('active');

    const priced = await quote(passenger, claim);
    expect(priced.covered).toBe(true);
    expect(priced.fare_paise).toBe(90_000);
    expect(priced.segment_ids).toHaveLength(2);
  });

  it('writes a real booking, takes a seat on every leg, and is idempotent', async () => {
    const passenger = await createUser('Chain Passenger');
    const driverA = await createApprovedDriver('Chain Driver A');
    const driverB = await createApprovedDriver('Chain Driver B');
    const { claim } = await fullRoute(passenger, driverA, driverB);

    const booked = await book(passenger, claim, 2, 1, 'double-tap-1');
    expect(booked.total_paise).toBe(90_000);
    expect(booked.fare_paise).toBe(90_000);
    expect(booked.segment_count).toBe(2);

    const [row] = await sql<{ status: string; passenger_id: string; total_paise: number }>(
      'select status, passenger_id, total_paise from public.chain_bookings where id = $1',
      [booked.booking_id],
    );
    expect(row).toEqual({ status: 'confirmed', passenger_id: passenger, total_paise: 90_000 });
    expect(await segmentSeats(claim)).toEqual([1, 1]);

    const [links] = await sql<{ n: number }>(
      'select count(*)::integer as n from public.chain_booking_segments where booking_id = $1',
      [booked.booking_id],
    );
    expect(links!.n).toBe(2);

    // The same key after a retry returns the first booking, not a second one.
    const retried = await book(passenger, claim, 2, 1, 'double-tap-1');
    expect(retried.booking_id).toBe(booked.booking_id);
    expect(await segmentSeats(claim)).toEqual([1, 1]);
  });

  it('refuses a route with a gap in the middle, even if the claim was forced open', async () => {
    const passenger = await createUser('Chain Passenger');
    const driverA = await createApprovedDriver('Chain Driver A');
    const driverB = await createApprovedDriver('Chain Driver B');
    const ends = await points();
    const claim = await createClaim(passenger, [ends.secondMiddle, ends.middle]);

    // Hops 0-1 and 2-3 are covered; hop 1-2 has no driver.
    await accept(driverA, claim, 0, 1);
    await accept(driverB, claim, 2, 3);
    await sql(`update public.route_claims set status = 'active' where id = $1`, [claim]);

    const priced = await quote(passenger, claim, 3);
    expect(priced.covered).toBe(false);
    expect(priced.fare_paise).toBe(0);

    const error = await pgError(book(passenger, claim, 3));
    expect(error.code).toBe(RT);
    expect(error.message).toContain('not covered');
  });

  it('never sells the last seat twice when two passengers book at once', async () => {
    const driverA = await createApprovedDriver('Chain Driver A');
    const driverB = await createApprovedDriver('Chain Driver B');
    const seller = await createUser('Chain Passenger');
    const ends = await points();
    const claim = await createClaim(seller, [ends.middle]);
    await accept(driverA, claim, 0, 1, 1);
    await accept(driverB, claim, 1, 2, 1);

    const [a, b] = await Promise.all([createUser('Racer A'), createUser('Racer B')]);
    let go!: () => void;
    const start = new Promise<void>((resolve) => {
      go = resolve;
    });
    const resultsPromise = Promise.all([attemptBook(a, claim, start), attemptBook(b, claim, start)]);
    go();
    const results = await resultsPromise;

    expect(results.filter((result) => result.won)).toHaveLength(1);
    expect(results.filter((result) => !result.won).every((result) => result.code === RT)).toBe(true);
    expect(await segmentSeats(claim)).toEqual([0, 0]);

    const [count] = await sql<{ n: number }>(
      'select count(*)::integer as n from public.chain_bookings where claim_id = $1',
      [claim],
    );
    expect(count!.n).toBe(1);
  });

  it('cancelling a chain booking gives every seat back', async () => {
    const passenger = await createUser('Chain Passenger');
    const driverA = await createApprovedDriver('Chain Driver A');
    const driverB = await createApprovedDriver('Chain Driver B');
    const { claim } = await fullRoute(passenger, driverA, driverB);

    const booked = await book(passenger, claim, 2, 2);
    expect(await segmentSeats(claim)).toEqual([0, 0]);

    await as(
      user(passenger),
      async (client) => {
        await client.query('select * from public.chain_cancel_booking($1::uuid)', [booked.booking_id]);
      },
      { commit: true },
    );

    expect(await segmentSeats(claim)).toEqual([2, 2]);
    const [row] = await sql<{ status: string; cancelled_at: Date | null }>(
      'select status, cancelled_at from public.chain_bookings where id = $1',
      [booked.booking_id],
    );
    expect(row!.status).toBe('cancelled');
    expect(row!.cancelled_at).not.toBeNull();
  });
});
