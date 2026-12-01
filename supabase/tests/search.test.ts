/**
 * Phase 4: search_trips(), what a passenger finds and what they never see.
 *
 * Other test files create trips at the same time, so each test looks only for
 * the trips it made.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { anon, as, closeDb, pgError, sql, user } from './support/db.ts';
import {
  type Direction,
  createApprovedDriver,
  createTrip,
  createUser,
  createVehicle,
  hubId,
  tripSeats,
  tripStop,
} from './support/fixtures.ts';

afterAll(closeDb);

interface Result {
  trip_id: string;
  pickup_hub_name: string;
  pickup_at: Date;
  drop_hub_name: string;
  drop_at: Date;
  seats_left: number;
  min_price_paise: number;
  max_price_paise: number;
  vehicle_model: string;
  layout_code: string;
  driver_name: string;
  is_own_trip: boolean;
}

/** A day in India, `days` from today, as YYYY-MM-DD. */
function indiaDay(days: number): string {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000);
  return ist.toISOString().slice(0, 10);
}

/** That day at hh:mm Indian time. */
function atIndiaTime(day: string, time: string): Date {
  return new Date(`${day}T${time}:00+05:30`);
}

async function trip(departureAt: Date, options: { direction?: Direction; publish?: boolean; driverName?: string } = {}) {
  const driver = await createApprovedDriver(options.driverName ?? 'Mohan Bisht');
  const vehicle = await createVehicle(driver);
  const id = await createTrip(driver, vehicle, { departureAt, ...options });
  return { driver, id };
}

async function search(
  from: string[],
  to: string[],
  day: string,
  passengers = 1,
  userId: string | null = null,
): Promise<Result[]> {
  const fromIds = await Promise.all(from.map(hubId));
  const toIds = await Promise.all(to.map(hubId));
  return as(userId === null ? anon : user(userId), async (c) => {
    const { rows } = await c.query<Result>('select * from public.search_trips($1::uuid[], $2::uuid[], $3::date, $4)', [
      fromIds,
      toIds,
      day,
      passengers,
    ]);
    return rows;
  });
}

const ids = (rows: Result[]) => rows.map((r) => r.trip_id);

describe('search_trips()', () => {
  it('finds a trip by its pickup and drop hubs and the day of the pickup in India', async () => {
    const day = indiaDay(9);
    const t = await trip(atIndiaTime(day, '04:30'));

    const [found] = (await search(['haldwani-bus-stand'], ['anand-vihar-isbt'], day)).filter((r) => r.trip_id === t.id);
    expect(found).toMatchObject({
      pickup_hub_name: 'Haldwani Bus Stand',
      drop_hub_name: 'Anand Vihar ISBT',
      seats_left: 6,
      min_price_paise: 65_000,
      max_price_paise: 65_000,
      vehicle_model: 'Innova Crysta',
      layout_code: 'suv_6_bench',
      driver_name: 'Mohan Bisht',
    });
    // Haldwani is 20 minutes after the first pickup; Anand Vihar 360.
    expect(found!.pickup_at.toISOString()).toBe(atIndiaTime(day, '04:50').toISOString());
    expect(found!.drop_at.toISOString()).toBe(atIndiaTime(day, '10:30').toISOString());
    expect(Object.keys(found!)).not.toContain('registration_number');
  });

  it('uses the Indian date, not the server\'s: 04:30 in India is the evening before in UTC', async () => {
    const day = indiaDay(10);
    const t = await trip(atIndiaTime(day, '04:30'));
    expect(ids(await search(['kathgodam-railway-station'], ['anand-vihar-isbt'], day))).toContain(t.id);
    expect(ids(await search(['kathgodam-railway-station'], ['anand-vihar-isbt'], indiaDay(9)))).not.toContain(t.id);
  });

  it('takes several hubs at once, for "anywhere in Delhi", and gives the first matching drop', async () => {
    const day = indiaDay(11);
    const t = await trip(atIndiaTime(day, '06:00'));
    const [found] = (await search(['rudrapur-bus-stand'], ['kashmere-gate-isbt', 'anand-vihar-isbt'], day)).filter(
      (r) => r.trip_id === t.id,
    );
    expect(found).toMatchObject({ pickup_hub_name: 'Rudrapur Bus Stand', drop_hub_name: 'Anand Vihar ISBT' });
  });

  it('never offers a ride the wrong way along the route', async () => {
    const day = indiaDay(12);
    const back = await trip(atIndiaTime(day, '08:00'), { direction: 'delhi-haldwani' });
    expect(ids(await search(['haldwani-bus-stand'], ['anand-vihar-isbt'], day))).not.toContain(back.id);
    expect(ids(await search(['anand-vihar-isbt'], ['haldwani-bus-stand'], day))).toContain(back.id);
  });

  it('leaves out drafts and trips whose bookings have closed', async () => {
    const day = indiaDay(13);
    const draft = await trip(atIndiaTime(day, '07:00'), { publish: false });
    expect(ids(await search(['haldwani-bus-stand'], ['anand-vihar-isbt'], day))).not.toContain(draft.id);

    const soon = await trip(new Date(Date.now() + 3 * 3_600_000));
    await sql('update public.trips set departure_at = now() + interval \'30 minutes\' where id = $1', [soon.id]);
    expect(ids(await search(['kathgodam-railway-station'], ['anand-vihar-isbt'], indiaDay(0)))).not.toContain(soon.id);
  });

  it('counts only seats that can still be held, and needs enough for every passenger', async () => {
    const day = indiaDay(14);
    const t = await trip(atIndiaTime(day, '05:00'));
    const seats = await tripSeats(t.id);
    const seat = (code: string) => seats.find((s) => s.seat_code === code)!.id;

    await sql(`update public.trip_seats set status = 'blocked' where id = $1`, [seat('3C')]);
    const passenger = await createUser();
    const [pickup, drop] = await Promise.all([tripStop(t.id, 'haldwani-bus-stand'), tripStop(t.id, 'anand-vihar-isbt')]);
    const [booking] = await as(
      user(passenger),
      async (c) =>
        (
          await c.query<{ id: string }>('select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
            t.id,
            pickup,
            drop,
            JSON.stringify(['1A', '2A'].map((code) => ({ seat_id: seat(code), name: 'Asha Rawat', gender: 'female' }))),
          ])
        ).rows,
      { commit: true },
    );

    const left = async (n: number) =>
      (await search(['haldwani-bus-stand'], ['anand-vihar-isbt'], day, n)).find((r) => r.trip_id === t.id)?.seats_left;
    expect(await left(3)).toBe(3);
    expect(await left(4)).toBeUndefined();

    // A lapsed hold gives its seats back at once.
    await sql(`update public.bookings set hold_expires_at = now() - interval '1 second' where id = $1`, [booking!.id]);
    expect(await left(5)).toBe(5);
  });

  it('shows drivers their own trips, marked as theirs, so they can see what passengers see (D69)', async () => {
    const day = indiaDay(15);
    const t = await trip(atIndiaTime(day, '05:00'));
    const own = async (userId: string | null) =>
      (await search(['haldwani-bus-stand'], ['anand-vihar-isbt'], day, 1, userId)).find((r) => r.trip_id === t.id)?.is_own_trip;
    expect(await own(t.driver)).toBe(true);
    expect(await own(await createUser())).toBe(false);
    expect(await own(null)).toBe(false);

    const listing = await as(user(t.driver), async (c) => (await c.query('select is_own_trip from public.trip_listing($1)', [t.id])).rows[0]);
    expect(listing).toEqual({ is_own_trip: true });
  });

  it('asks for between 1 and 6 passengers', async () => {
    const err = await pgError(search(['haldwani-bus-stand'], ['anand-vihar-isbt'], indiaDay(1), 7));
    expect({ code: err.code, message: err.message }).toEqual({ code: 'RT001', message: 'Choose between 1 and 6 passengers.' });
  });
});
