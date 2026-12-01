/**
 * Phase 6: bookings closing and the frozen passenger list (rule 4), starting
 * a trip with a selfie, location while it runs, family links, SOS, and ending
 * a trip with the driver's earnings in the ledger (D8).
 *
 * Time is moved by changing a trip's departure as the owner: bookings close a
 * fixed time before it.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { ERR, anon, as, closeDb, pgError, sql, user } from './support/db.ts';
import { createAdmin, createApprovedDriver, createTrip, createUser, createVehicle, tripSeats, tripStop } from './support/fixtures.ts';

afterAll(closeDb);

const RT = 'RT001';

async function setup() {
  const driver = await createApprovedDriver('Mohan Bisht');
  const vehicle = await createVehicle(driver);
  const trip = await createTrip(driver, vehicle);
  const seats = await tripSeats(trip);
  const seatId = (code: string) => seats.find((s) => s.seat_code === code)!.id;
  const pickup = await tripStop(trip, 'haldwani-bus-stand');
  const drop = await tripStop(trip, 'anand-vihar-isbt');
  return { driver, vehicle, trip, seatId, pickup, drop };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function hold(userId: string, t: Setup, codes: string[], name = 'Asha Rawat'): Promise<string> {
  return as(
    user(userId),
    async (c) =>
      (
        await c.query<{ id: string }>('select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
          t.trip,
          t.pickup,
          t.drop,
          JSON.stringify(codes.map((code) => ({ seat_id: t.seatId(code), name, gender: 'female' }))),
        ])
      ).rows[0]!.id,
    { commit: true },
  );
}

async function paid(userId: string, t: Setup, codes: string[], name?: string): Promise<string> {
  const id = await hold(userId, t, codes, name);
  const [b] = await sql<{ total_paise: number }>('select total_paise from public.bookings where id = $1', [id]);
  const order = `order_${randomUUID()}`;
  await sql('select public.payment_record_order($1, $2, $3)', [id, order, b!.total_paise]);
  await sql('select * from public.payment_confirm($1, $2, $3)', [order, `pay_${order}`, b!.total_paise]);
  return id;
}

/** Departure in `minutes` from now; bookings close 60 minutes before it. */
async function departIn(t: Setup, minutes: number) {
  await sql(`update public.trips set departure_at = now() + make_interval(mins => $2) where id = $1`, [t.trip, minutes]);
}

async function rpc<T>(userId: string | null, query: string, params: unknown[] = [], commit = true): Promise<T[]> {
  return as(userId === null ? anon : user(userId), async (c) => (await c.query(query, params)).rows as T[], { commit });
}

async function refusal(promise: Promise<unknown>) {
  const err = await pgError(promise);
  return { code: err.code, message: err.message };
}

async function selfie(driver: string): Promise<string> {
  const path = `${driver}/${randomUUID()}.jpg`;
  await sql(`insert into storage.objects (bucket_id, name) values ('trip-selfies', $1)`, [path]);
  return path;
}

async function tripStatus(t: Setup) {
  const [row] = await sql<{ status: string }>('select status from public.trips where id = $1', [t.trip]);
  return row!.status;
}

/** A trip with one paid passenger, bookings closed, started by its driver. */
async function running() {
  const t = await setup();
  const passenger = await createUser('Neha Joshi');
  const booking = await paid(passenger, t, ['2A']);
  await departIn(t, 20);
  await rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, await selfie(t.driver)]);
  return { t, passenger, booking };
}

describe('bookings close and the passenger list is frozen (rule 4)', () => {
  it('lets unpaid holds go, closes the trip and freezes the paid seats in pickup order', async () => {
    const t = await setup();
    await paid(await createUser(), t, ['2B'], 'Neha Joshi');
    await paid(await createUser(), t, ['1A'], 'Ravi Kumar');
    const unpaid = await hold(await createUser(), t, ['3A']);

    const preview = (await rpc<{ m: { final: boolean; passengers: { seat_code: string }[] } }>(t.driver, 'select public.trip_manifest($1) as m', [t.trip]))[0]!.m;
    expect(preview.final).toBe(false);
    expect(preview.passengers.map((p) => p.seat_code)).toEqual(['1A', '2B']);

    await departIn(t, 30);
    await sql('select private.close_due_bookings()');
    expect(await tripStatus(t)).toBe('booking_closed');
    const [b] = await sql<{ status: string }>('select status from public.bookings where id = $1', [unpaid]);
    expect(b!.status).toBe('expired');

    const manifest = (await rpc<{ m: { final: boolean; passengers: Record<string, unknown>[] } }>(t.driver, 'select public.trip_manifest($1) as m', [t.trip]))[0]!.m;
    expect(manifest.final).toBe(true);
    expect(manifest.passengers.map((p) => [p.seat_code, p.passenger_name, p.pickup_hub, p.drop_hub])).toEqual([
      ['1A', 'Ravi Kumar', 'Haldwani Bus Stand', 'Anand Vihar ISBT'],
      ['2B', 'Neha Joshi', 'Haldwani Bus Stand', 'Anand Vihar ISBT'],
    ]);
    expect((await pgError(sql(`update public.trip_manifests set passenger_count = 0 where trip_id = $1`, [t.trip]))).code).toBeTruthy();
  });

  it('shows the list only to the trip\'s driver and admins', async () => {
    const t = await setup();
    for (const who of [await createUser(), await createApprovedDriver()]) {
      expect(await refusal(rpc(who, 'select public.trip_manifest($1)', [t.trip]))).toEqual({ code: RT, message: 'This trip is not one of yours.' });
    }
    await rpc(await createAdmin(), 'select public.trip_manifest($1)', [t.trip]);
  });
});

describe('starting a trip', () => {
  it('waits until 30 minutes before departure and needs a selfie taken then', async () => {
    const t = await setup();
    await departIn(t, 180);
    const early = await refusal(rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, await selfie(t.driver)]));
    expect(early.code).toBe(RT);
    expect(early.message).toMatch(/^You can start this trip from \d\d:\d\d\.$/);

    await departIn(t, 20);
    expect((await refusal(rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, `${t.driver}/missing.jpg`]))).message).toBe(
      'Take a selfie to start the trip.',
    );
    const other = await createApprovedDriver();
    expect((await refusal(rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, await selfie(other)]))).message).toBe(
      'Take a selfie to start the trip.',
    );

    const path = await selfie(t.driver);
    await rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, path]);
    expect(await tripStatus(t)).toBe('in_progress');
    const [s] = await sql<{ storage_path: string; match_status: string }>('select storage_path, match_status from public.trip_selfies where trip_id = $1', [t.trip]);
    expect(s).toEqual({ storage_path: path, match_status: 'not_checked' });
    expect((await refusal(rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, path]))).message).toBe('This trip has already started.');
  });

  it('closes bookings first and freezes the list, and allows one trip at a time', async () => {
    const t = await setup();
    await paid(await createUser(), t, ['2A']);
    await departIn(t, 20);
    await rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, await selfie(t.driver)]);
    const [m] = await sql<{ passenger_count: number }>('select passenger_count from public.trip_manifests where trip_id = $1', [t.trip]);
    expect(m!.passenger_count).toBe(1);

    const second = await createTrip(t.driver, t.vehicle);
    await sql(`update public.trips set departure_at = now() + interval '10 minutes' where id = $1`, [second]);
    expect((await refusal(rpc(t.driver, 'select public.trip_start($1, $2)', [second, await selfie(t.driver)]))).message).toBe(
      'End your other trip before starting this one.',
    );
  });
});

describe('location while the trip runs', () => {
  it('takes the driver\'s points and shows the latest to paid passengers only', async () => {
    const { t, passenger } = await running();
    const now = Date.now();
    const points = [0, 1, 2].map((i) => ({ lat: 29.2 - i * 0.01, lng: 79.5 - i * 0.01, accuracy_m: 8, speed_mps: 14, recorded_at: new Date(now - (3 - i) * 10_000).toISOString() }));
    points.push({ lat: 1, lng: 1, accuracy_m: 1, speed_mps: 0, recorded_at: new Date(now + 3_600_000).toISOString() });
    const [added] = await rpc<{ n: number }>(t.driver, 'select public.trip_locations_add($1, $2::jsonb) as n', [t.trip, JSON.stringify(points)]);
    expect(added!.n).toBe(3);

    const [live] = await rpc<{ l: { status: string; position: { lat: number }; trail: number[][] } }>(passenger, 'select public.trip_live($1) as l', [t.trip]);
    expect(live!.l).toMatchObject({ status: 'in_progress', position: { lat: 29.18 } });
    expect(live!.l.trail).toHaveLength(3);

    expect((await refusal(rpc(await createUser(), 'select public.trip_live($1)', [t.trip]))).message).toBe('This trip is not one of yours.');
    const stranger = await createApprovedDriver();
    expect(await refusal(rpc(stranger, 'select public.trip_locations_add($1, $2::jsonb)', [t.trip, JSON.stringify(points.slice(0, 1))]))).toEqual({
      code: RT,
      message: 'This trip is not one of yours.',
    });
  });

  it('refuses points before the trip starts', async () => {
    const t = await setup();
    expect(
      await refusal(
        rpc(t.driver, 'select public.trip_locations_add($1, $2::jsonb)', [t.trip, JSON.stringify([{ lat: 29, lng: 79, recorded_at: new Date().toISOString() }])]),
      ),
    ).toEqual({ code: RT, message: 'This trip is not running, so its positions cannot be added.' });
  });

  it('takes points queued without signal after the trip ends, only from during the trip, for a day (D79)', async () => {
    const { t } = await running();
    const startedAt = Date.now();
    await new Promise((r) => setTimeout(r, 50));
    await rpc(t.driver, 'select public.trip_end($1)', [t.trip]);

    const during = new Date(startedAt + 10).toISOString();
    const after = new Date(Date.now() + 60_000).toISOString();
    const before = new Date(startedAt - 3_600_000).toISOString();
    const [added] = await rpc<{ n: number }>(t.driver, 'select public.trip_locations_add($1, $2::jsonb) as n', [
      t.trip,
      JSON.stringify([
        { lat: 29.1, lng: 79.4, recorded_at: during },
        { lat: 29.0, lng: 79.3, recorded_at: after },
        { lat: 28.9, lng: 79.2, recorded_at: before },
      ]),
    ]);
    expect(added!.n).toBe(1);

    await sql(`update public.trips set ended_at = now() - interval '25 hours' where id = $1`, [t.trip]);
    expect((await refusal(rpc(t.driver, 'select public.trip_locations_add($1, $2::jsonb)', [t.trip, JSON.stringify([{ lat: 29, lng: 79, recorded_at: during }])]))).message).toBe(
      'This trip is not running, so its positions cannot be added.',
    );
  });
});

describe('the family link', () => {
  it('shows family the car, the stops and where the car is, without an account, until it is revoked', async () => {
    const { t, passenger, booking } = await running();
    await rpc(t.driver, 'select public.trip_locations_add($1, $2::jsonb)', [
      t.trip,
      JSON.stringify([{ lat: 28.9, lng: 79.4, recorded_at: new Date().toISOString() }]),
    ]);
    const [link] = await rpc<{ token: string }>(passenger, 'select * from public.share_link_create($1)', [booking]);
    const [again] = await rpc<{ token: string }>(passenger, 'select * from public.share_link_create($1)', [booking]);
    expect(again!.token).toBe(link!.token);
    expect(link!.token).toMatch(/^[0-9a-f]{64}$/);

    const [view] = await rpc<{ v: Record<string, unknown> }>(null, 'select public.share_link_view($1) as v', [link!.token]);
    expect(view!.v).toMatchObject({
      origin: 'Haldwani',
      destination: 'Delhi',
      driver_name: 'Mohan Bisht',
      vehicle: { model: 'Innova Crysta' },
      pickup: { hub: 'Haldwani Bus Stand' },
      drop: { hub: 'Anand Vihar ISBT' },
      live: { status: 'in_progress', position: { lat: 28.9, lng: 79.4 } },
    });
    expect(JSON.stringify(view!.v)).not.toContain('Asha Rawat');

    expect((await rpc<{ v: unknown }>(null, 'select public.share_link_view($1) as v', ['0'.repeat(64)]))[0]!.v).toBeNull();
    await rpc(passenger, 'select public.share_link_revoke($1)', [booking]);
    expect((await rpc<{ v: unknown }>(null, 'select public.share_link_view($1) as v', [link!.token]))[0]!.v).toBeNull();
  });

  it('is only for the passenger\'s own paid booking', async () => {
    const { booking } = await running();
    expect((await refusal(rpc(await createUser(), 'select * from public.share_link_create($1)', [booking]))).message).toBe(
      'Only a paid booking of yours can be shared.',
    );
  });
});

describe('SOS', () => {
  it('arrives open, tied to the passenger\'s trip, and reaches admins', async () => {
    const { t, passenger, booking } = await running();
    const [raised] = await rpc<{ id: string }>(passenger, 'select public.sos_raise($1, $2, $3, $4) as id', [booking, 28.95, 79.41, 'Driver is unwell']);
    const [row] = await sql<{ status: string; trip_id: string }>('select status, trip_id from public.sos_alerts where id = $1', [raised!.id]);
    expect(row).toEqual({ status: 'open', trip_id: t.trip });

    const list = await rpc<{ id: string; trip_label: string; driver_name: string; message: string }>(await createAdmin(), 'select * from public.sos_list()');
    expect(list.find((a) => a.id === raised!.id)).toMatchObject({ trip_label: 'Haldwani to Delhi', driver_name: 'Mohan Bisht', message: 'Driver is unwell' });
    expect(await rpc(passenger, 'select * from public.sos_list()')).toEqual([]);
  });

  it('works without a booking, and never ties itself to someone else\'s', async () => {
    const { booking } = await running();
    const stranger = await createUser();
    const [raised] = await rpc<{ id: string }>(stranger, 'select public.sos_raise($1, null, null) as id', [booking]);
    const [row] = await sql<{ trip_id: string | null; booking_id: string | null }>('select trip_id, booking_id from public.sos_alerts where id = $1', [raised!.id]);
    expect(row).toEqual({ trip_id: null, booking_id: null });
  });
});

describe('ending a trip', () => {
  it('completes bookings and writes the driver\'s earnings, including seats cancelled after bookings closed (D8)', async () => {
    const t = await setup();
    const travelled = await paid(await createUser(), t, ['2A']);
    const freeCancel = await createUser();
    const cancelledEarly = await paid(freeCancel, t, ['2B']);
    await sql('select * from public.booking_cancel($1, $2)', [cancelledEarly, freeCancel]);
    const lateCancel = await createUser();
    const cancelledLate = await paid(lateCancel, t, ['2C']);

    await departIn(t, 20);
    await sql('select private.close_due_bookings()');
    await sql('select * from public.booking_cancel($1, $2)', [cancelledLate, lateCancel]);
    await rpc(t.driver, 'select public.trip_start($1, $2)', [t.trip, await selfie(t.driver)]);
    expect((await refusal(rpc(await createApprovedDriver(), 'select public.trip_end($1)', [t.trip]))).message).toBe('This trip is not one of yours.');
    await rpc(t.driver, 'select public.trip_end($1)', [t.trip]);

    expect(await tripStatus(t)).toBe('completed');
    const [b] = await sql<{ status: string }>('select status from public.bookings where id = $1', [travelled]);
    expect(b!.status).toBe('completed');

    const ledger = await sql<{ entry_type: string; amount_paise: number; seat: string }>(
      `select e.entry_type, e.amount_paise, ts.seat_code as seat
       from public.ledger_entries e join public.booking_seats bs on bs.id = e.booking_seat_id join public.trip_seats ts on ts.id = bs.trip_seat_id
       where e.trip_id = $1 order by ts.seat_code, e.amount_paise desc`,
      [t.trip],
    );
    const [seat] = await sql<{ fare_paise: number; commission_paise: number }>(
      `select bs.fare_paise, bs.commission_paise from public.booking_seats bs join public.booking_legs l on l.id = bs.booking_leg_id where l.booking_id = $1`,
      [travelled],
    );
    expect(ledger).toEqual([
      { entry_type: 'trip_fare', amount_paise: seat!.fare_paise, seat: '2A' },
      { entry_type: 'commission', amount_paise: -seat!.commission_paise, seat: '2A' },
      { entry_type: 'trip_fare', amount_paise: seat!.fare_paise, seat: '2C' },
      { entry_type: 'commission', amount_paise: -seat!.commission_paise, seat: '2C' },
    ]);
    expect((await refusal(rpc(t.driver, 'select public.trip_end($1)', [t.trip]))).message).toBe('Only a trip in progress can be ended.');
  });

  it('stops family links showing the car two hours after the end', async () => {
    const { t, passenger, booking } = await running();
    await rpc(passenger, 'select * from public.share_link_create($1)', [booking]);
    await rpc(t.driver, 'select public.trip_end($1)', [t.trip]);
    const [link] = await sql<{ hours: string }>(
      `select round(extract(epoch from expires_at - now()) / 3600) as hours from public.trip_share_links where booking_id = $1`,
      [booking],
    );
    expect(Number(link!.hours)).toBe(2);
  });
});
