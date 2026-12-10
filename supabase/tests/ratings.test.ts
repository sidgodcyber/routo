/**
 * Phase 8: ratings both ways (D101). The passenger rates the driver and the
 * driver rates each passenger, once per ride each way, within 14 days of the
 * trip ending; the driver's average feeds search.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { ERR, as, closeDb, pgError, sql, user } from './support/db.ts';
import { createAdmin, createApprovedDriver, createTrip, createUser, createVehicle, tripSeats, tripStop } from './support/fixtures.ts';

afterAll(closeDb);

const RT = 'RT001';

async function rpc<T = Record<string, unknown>>(userId: string, query: string, params: unknown[] = []): Promise<T[]> {
  return as(user(userId), async (c) => (await c.query(query, params)).rows as T[], { commit: true });
}

async function refusal(promise: Promise<unknown>) {
  const err = await pgError(promise);
  return { code: err.code, message: err.message };
}

/** A trip with two paid passengers, driven and ended. */
async function endedTrip() {
  const driver = await createApprovedDriver('Mohan Bisht');
  const trip = await createTrip(driver, await createVehicle(driver));
  const seats = await tripSeats(trip);
  const pickup = await tripStop(trip, 'haldwani-bus-stand');
  const drop = await tripStop(trip, 'anand-vihar-isbt');

  async function book(passenger: string, code: string, name: string): Promise<string> {
    const [{ id }] = await rpc<{ id: string }>(passenger, 'select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
      trip,
      pickup,
      drop,
      JSON.stringify([{ seat_id: seats.find((s) => s.seat_code === code)!.id, name, gender: 'female' }]),
    ]) as [{ id: string }];
    const [b] = await sql<{ total_paise: number }>('select total_paise from public.bookings where id = $1', [id]);
    const order = `order_${randomUUID()}`;
    await sql('select public.payment_record_order($1, $2, $3)', [id, order, b!.total_paise]);
    await sql('select * from public.payment_confirm($1, $2, $3)', [order, `pay_${order}`, b!.total_paise]);
    return id;
  }

  const asha = await createUser('Asha Rawat');
  const neha = await createUser('Neha Joshi');
  const ashaBooking = await book(asha, '2A', 'Asha Rawat');
  const nehaBooking = await book(neha, '2B', 'Neha Joshi');
  return { driver, trip, asha, neha, ashaBooking, nehaBooking };
}

async function runAndEnd(t: { driver: string; trip: string }) {
  await sql(`update public.trips set departure_at = now() + interval '20 minutes' where id = $1`, [t.trip]);
  const path = `${t.driver}/${randomUUID()}.jpg`;
  await sql(`insert into storage.objects (bucket_id, name) values ('trip-selfies', $1)`, [path]);
  await rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, path]);
  await rpc(t.driver, 'select public.trip_end($1)', [t.trip]);
}

async function driverRating(driver: string) {
  const [row] = await sql<{ rating_avg: string | null; rating_count: number }>('select rating_avg, rating_count from public.drivers where user_id = $1', [driver]);
  return row!;
}

describe('rating a ride (D101)', () => {
  it('waits until the ride has ended', async () => {
    const t = await endedTrip();
    expect(await refusal(rpc(t.asha, 'select public.rate_ride($1, 5)', [t.ashaBooking]))).toEqual({
      code: RT,
      message: 'A ride can be rated once it has ended.',
    });
    const [{ r }] = await rpc<{ r: unknown }>(t.asha, 'select public.my_rating($1) as r', [t.ashaBooking]) as [{ r: unknown }];
    expect(r).toEqual({ given: null, can_rate: false, rate_until: null });
  });

  it('lets each passenger rate the driver once, and keeps the driver\'s average for search', async () => {
    const t = await endedTrip();
    await runAndEnd(t);

    await rpc(t.asha, 'select public.rate_ride($1, 5, $2)', [t.ashaBooking, '  Calm driver, on time.  ']);
    await rpc(t.neha, 'select public.rate_ride($1, 4)', [t.nehaBooking]);
    expect(await driverRating(t.driver)).toEqual({ rating_avg: '4.50', rating_count: 2 });

    const [{ r }] = await rpc<{ r: { given: unknown; can_rate: boolean } }>(t.asha, 'select public.my_rating($1) as r', [t.ashaBooking]) as [
      { r: { given: unknown; can_rate: boolean } },
    ];
    expect(r).toMatchObject({ given: { stars: 5, comment: 'Calm driver, on time.' }, can_rate: false });

    expect(await refusal(rpc(t.asha, 'select public.rate_ride($1, 1)', [t.ashaBooking]))).toEqual({ code: RT, message: 'You have already rated this ride.' });
  });

  it('lets the driver rate each passenger, and shows staff the passenger\'s average', async () => {
    const t = await endedTrip();
    await runAndEnd(t);

    const before = await rpc<{ booking_id: string; passenger_names: string; seats: number; stars: number | null; can_rate: boolean }>(
      t.driver,
      'select * from public.trip_ratings($1)',
      [t.trip],
    );
    expect(before.map((r) => [r.passenger_names, r.seats, r.stars, r.can_rate])).toEqual([
      ['Asha Rawat', 1, null, true],
      ['Neha Joshi', 1, null, true],
    ]);

    await rpc(t.driver, 'select public.rate_ride($1, 2, $2)', [t.ashaBooking, 'Was 25 minutes late to the pickup']);
    const after = await rpc<{ stars: number | null; can_rate: boolean }>(t.driver, 'select stars, can_rate from public.trip_ratings($1)', [t.trip]);
    expect(after).toEqual([
      { stars: 2, can_rate: false },
      { stars: null, can_rate: true },
    ]);
    // A passenger's rating is not part of the driver's average.
    expect(await driverRating(t.driver)).toEqual({ rating_avg: null, rating_count: 0 });

    const admin = await createAdmin();
    const [{ v }] = await rpc<{ v: unknown }>(admin, 'select public.booking_ratings_admin($1) as v', [t.ashaBooking]) as [{ v: unknown }];
    expect(v).toMatchObject({
      ratings: [{ direction: 'driver_to_passenger', stars: 2, comment: 'Was 25 minutes late to the pickup' }],
      passenger: { avg: 2, count: 1 },
    });
    expect(await refusal(rpc(t.driver, 'select public.booking_ratings_admin($1)', [t.ashaBooking]))).toMatchObject({ code: RT });
  });

  it('refuses strangers, bad stars, long comments and rides more than 14 days old', async () => {
    const t = await endedTrip();
    await runAndEnd(t);
    const stranger = await createUser();
    expect(await refusal(rpc(stranger, 'select public.rate_ride($1, 5)', [t.ashaBooking]))).toEqual({ code: RT, message: 'This ride is not one of yours.' });
    expect(await refusal(rpc(t.neha, 'select public.rate_ride($1, 5)', [t.ashaBooking]))).toEqual({ code: RT, message: 'This ride is not one of yours.' });
    expect(await refusal(rpc(stranger, 'select * from public.trip_ratings($1)', [t.trip]))).toEqual({ code: RT, message: 'This trip is not one of yours.' });
    expect(await refusal(rpc(t.asha, 'select public.rate_ride($1, 6)', [t.ashaBooking]))).toEqual({ code: RT, message: 'Choose 1 to 5 stars.' });
    expect(await refusal(rpc(t.asha, 'select public.rate_ride($1, 5, $2)', [t.ashaBooking, 'x'.repeat(501)]))).toEqual({
      code: RT,
      message: 'Keep the comment to 500 characters.',
    });

    await sql(`update public.trips set ended_at = now() - interval '15 days' where id = $1`, [t.trip]);
    expect(await refusal(rpc(t.asha, 'select public.rate_ride($1, 5)', [t.ashaBooking]))).toEqual({
      code: RT,
      message: 'Rides can be rated for 14 days after they end.',
    });
  });

  it('cannot be written, changed or removed by an app directly', async () => {
    const t = await endedTrip();
    await runAndEnd(t);
    await rpc(t.asha, 'select public.rate_ride($1, 5)', [t.ashaBooking]);
    expect((await pgError(rpc(t.asha, `update public.ratings set stars = 1 where rater_id = $1`, [t.asha]))).code).toBe(ERR.insufficientPrivilege);
    expect((await pgError(sql(`delete from public.ratings where rater_id = $1`, [t.asha]))).message).toMatch(/append-only|cannot|not allowed/i);
  });
});
