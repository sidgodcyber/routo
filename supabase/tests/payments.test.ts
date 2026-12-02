/**
 * Phase 5: paying for held seats, cancelling, refunds (rule 8), and the hold
 * limits of D67. The payment_* and *_cancel functions are called by the Edge
 * Functions with the service role; here they are called as the database owner,
 * which is the same thing for SECURITY DEFINER functions.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { quoteSeatCancellation } from '../../packages/shared/src/cancellation.ts';
import { ERR, as, closeDb, pgError, sql, user } from './support/db.ts';
import {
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
let orderCounter = 0;

async function setup(options: { departureAt?: Date } = {}) {
  const driver = await createApprovedDriver();
  const vehicle = await createVehicle(driver);
  const trip = await createTrip(driver, vehicle, options);
  const seats = await tripSeats(trip);
  const seatId = (code: string) => seats.find((s) => s.seat_code === code)!.id;
  const pickup = await tripStop(trip, 'haldwani-bus-stand');
  const drop = await tripStop(trip, 'anand-vihar-isbt');
  return { driver, trip, seatId, pickup, drop };
}
type Setup = Awaited<ReturnType<typeof setup>>;

async function hold(userId: string, t: Setup, codes: string[]): Promise<string> {
  return as(
    user(userId),
    async (c) =>
      (
        await c.query<{ id: string }>('select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
          t.trip,
          t.pickup,
          t.drop,
          JSON.stringify(codes.map((code) => ({ seat_id: t.seatId(code), name: 'Asha Rawat', gender: 'female' }))),
        ])
      ).rows[0]!.id,
    { commit: true },
  );
}

async function refusal(promise: Promise<unknown>) {
  const err = await pgError(promise);
  return { code: err.code, message: err.message };
}

async function lapse(bookingId: string, ago = '1 second') {
  await sql(`update public.bookings set hold_expires_at = now() - $2::interval where id = $1`, [bookingId, ago]);
  await sql(`update public.trip_seats set held_until = now() - $2::interval where booking_id = $1`, [bookingId, ago]);
}

async function booking(id: string) {
  const [row] = await sql<{ status: string; total_paise: number; refund_paise: number; cancellation_fee_paise: number; hold_expires_at: Date }>(
    'select status, total_paise, refund_paise, cancellation_fee_paise, hold_expires_at from public.bookings where id = $1',
    [id],
  );
  return row!;
}

/** Starts paying: an order is recorded as the Edge Function does after Razorpay creates it. */
async function order(bookingId: string): Promise<string> {
  const orderId = `order_test_${++orderCounter}_${Date.now()}`;
  const { total_paise } = await booking(bookingId);
  await sql('select public.payment_record_order($1, $2, $3)', [bookingId, orderId, total_paise]);
  return orderId;
}

async function confirm(orderId: string, amount?: number) {
  const [payment] = await sql<{ amount_paise: number }>('select amount_paise from public.payments where provider_order_id = $1', [orderId]);
  const [row] = await sql<{ outcome: string; refund_id: string | null; refund_paise: number | null }>(
    'select outcome, refund_id, refund_paise from public.payment_confirm($1, $2, $3, $4)',
    [orderId, `pay_${orderId}`, amount ?? payment!.amount_paise, 'card'],
  );
  return row!;
}

/** A held booking, paid for. */
async function paidBooking(userId: string, t: Setup, codes: string[]) {
  const id = await hold(userId, t, codes);
  await confirm(await order(id));
  return id;
}

describe('D67: holding without paying', () => {
  it('limits the seats one account holds at once, across all trips', async () => {
    const passenger = await createUser();
    await hold(passenger, await setup(), ['2A', '2B', '2C', '3A']);
    expect(await refusal(hold(passenger, await setup(), ['2A', '2B', '2C']))).toEqual({
      code: RT,
      message: 'You can hold up to 6 seats at a time, and you already hold 4 on other trips. Pay for them or let some go first.',
    });
    await hold(passenger, await setup(), ['2A', '2B']);
  });

  it('counts only holds still in time, and paid seats not at all', async () => {
    const passenger = await createUser();
    const lapsed = await hold(passenger, await setup(), ['2A', '2B', '2C', '3A']);
    await lapse(lapsed);
    await paidBooking(passenger, await setup(), ['2A', '2B', '2C']);
    await hold(passenger, await setup(), ['2A', '2B', '2C', '3A', '3C', '1A']);
  });

  it('makes someone who held seats on a trip 3 times without paying wait 6 hours', async () => {
    const t = await setup();
    const passenger = await createUser();
    await lapse(await hold(passenger, t, ['2A']));
    const released = await hold(passenger, t, ['2A']);
    await as(user(passenger), (c) => c.query('select public.release_hold($1)', [released]), { commit: true });
    // Choosing other seats replaces a hold; that is not counted.
    await hold(passenger, t, ['2B']);
    await lapse(await hold(passenger, t, ['2C']));

    const refused = await refusal(hold(passenger, t, ['2A']));
    expect(refused.code).toBe(RT);
    expect(refused.message).toMatch(/^You have held seats on this trip 3 times without paying\. You can hold seats on it again after .+\.$/);

    // Other trips are not affected.
    await hold(passenger, await setup(), ['2A']);
  });

  it('lets them hold again once the wait is over', async () => {
    const t = await setup();
    const passenger = await createUser();
    for (let i = 0; i < 3; i += 1) await lapse(await hold(passenger, t, ['2A']), '7 hours');
    await hold(passenger, t, ['2A']);
  });
});

describe('paying', () => {
  it('prepares a payment only for the passenger\'s own seats that are still held', async () => {
    const t = await setup();
    const passenger = await createUser('Neha Joshi');
    const id = await hold(passenger, t, ['2A', '2B']);

    const [ready] = await sql<{ amount_paise: number; passenger_name: string; open_order_id: string | null }>(
      'select amount_paise, passenger_name, open_order_id from public.payment_prepare($1, $2)',
      [id, passenger],
    );
    expect(ready).toEqual({ amount_paise: 130_000, passenger_name: 'Neha Joshi', open_order_id: null });

    expect(await refusal(sql('select * from public.payment_prepare($1, $2)', [id, await createUser()]))).toEqual({
      code: RT,
      message: 'This booking is not one of yours.',
    });
    await lapse(id);
    expect(await refusal(sql('select * from public.payment_prepare($1, $2)', [id, passenger]))).toEqual({
      code: RT,
      message: 'These seats are no longer held. Choose seats again.',
    });
  });

  it('gives the passenger 10 minutes to pay once they start, once', async () => {
    const t = await setup();
    const passenger = await createUser();
    const id = await hold(passenger, t, ['2A']);
    const orderId = await order(id);

    const minutes = (new Date((await booking(id)).hold_expires_at).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9.5);
    expect(minutes).toBeLessThanOrEqual(10);
    const [seat] = await sql<{ held_until: Date }>('select held_until from public.trip_seats where id = $1', [t.seatId('2A')]);
    expect(seat!.held_until).toEqual((await booking(id)).hold_expires_at);

    const [ready] = await sql<{ open_order_id: string }>('select open_order_id from public.payment_prepare($1, $2)', [id, passenger]);
    expect(ready!.open_order_id).toBe(orderId);

    // A failed attempt, then a new order: no second extension.
    await sql('select public.payment_failed($1, $2)', [orderId, 'pay_failed']);
    const before = (await booking(id)).hold_expires_at;
    await order(id);
    expect((await booking(id)).hold_expires_at).toEqual(before);
  });

  it('confirms the booking and books its seats, once, whoever reports the payment first', async () => {
    const t = await setup();
    const passenger = await createUser();
    const id = await hold(passenger, t, ['2A', '2B']);
    const orderId = await order(id);

    expect(await confirm(orderId)).toEqual({ outcome: 'confirmed', refund_id: null, refund_paise: null });
    expect(await confirm(orderId)).toEqual({ outcome: 'already_confirmed', refund_id: null, refund_paise: null });

    expect((await booking(id)).status).toBe('confirmed');
    const seats = await sql<{ status: string; held_until: Date | null }>(
      `select status, held_until from public.trip_seats where trip_id = $1 and booking_id = $2 order by seat_no`,
      [t.trip, id],
    );
    expect(seats).toEqual([
      { status: 'booked', held_until: null },
      { status: 'booked', held_until: null },
    ]);
    const [payment] = await sql<{ status: string; provider_payment_id: string }>(
      'select status, provider_payment_id from public.payments where provider_order_id = $1',
      [orderId],
    );
    expect(payment).toEqual({ status: 'captured', provider_payment_id: `pay_${orderId}` });
  });

  it('refuses a payment whose amount is not the order\'s', async () => {
    const t = await setup();
    const id = await hold(await createUser(), t, ['2A']);
    const err = await pgError(confirm(await order(id), 100));
    expect(err.code).toBe(ERR.checkViolation);
  });

  it('keeps a booking paid late if its seats are still free', async () => {
    const t = await setup();
    const id = await hold(await createUser(), t, ['2A']);
    const orderId = await order(id);
    await lapse(id);
    await hold(await createUser(), t, ['3C']); // tidies the lapsed hold
    expect((await booking(id)).status).toBe('expired');

    expect((await confirm(orderId)).outcome).toBe('confirmed');
    expect((await booking(id)).status).toBe('confirmed');
  });

  it('refunds a payment in full when the seats went to someone else meanwhile', async () => {
    const t = await setup();
    const late = await hold(await createUser(), t, ['2A']);
    const orderId = await order(late);
    await lapse(late);
    const other = await hold(await createUser(), t, ['2A']);

    const result = await confirm(orderId);
    expect(result).toMatchObject({ outcome: 'seats_lost', refund_paise: 65_000 });
    const [refund] = await sql<{ reason: string; amount_paise: number; status: string }>(
      'select reason, amount_paise, status from public.refunds where id = $1',
      [result.refund_id],
    );
    expect(refund).toEqual({ reason: 'paid_after_hold_expired', amount_paise: 65_000, status: 'pending' });
    expect((await booking(late)).status).toBe('expired');
    expect((await booking(other)).status).toBe('pending_payment');
  });

  it('refunds a second payment for a booking already paid for', async () => {
    const t = await setup();
    const id = await paidBooking(await createUser(), t, ['2A']);
    const second = `order_dup_${Date.now()}`;
    await sql(`insert into public.payments (booking_id, provider_order_id, amount_paise) values ($1, $2, 65000)`, [id, second]);
    expect(await confirm(second)).toMatchObject({ outcome: 'duplicate_refunded', refund_paise: 65_000 });
    expect((await booking(id)).status).toBe('confirmed');
  });

  it('leaves the hold in place when a payment fails, so the passenger can try again', async () => {
    const t = await setup();
    const id = await hold(await createUser(), t, ['2A']);
    const orderId = await order(id);
    await sql('select public.payment_failed($1, $2)', [orderId, 'pay_x']);
    expect((await booking(id)).status).toBe('pending_payment');
    const [payment] = await sql<{ status: string }>('select status from public.payments where provider_order_id = $1', [orderId]);
    expect(payment!.status).toBe('failed');
  });
});

describe('cancelling (rule 8)', () => {
  it('works out fees exactly as packages/shared does', async () => {
    const settings = { cancellationWindowHours: 24, cancellationFeeBps: 1000, cancellationFeeCapPaise: 10_000, refundAfterBookingClose: false };
    const now = new Date();
    const cases: { price: number; departHours: number }[] = [];
    for (const price of [100, 999, 50_000, 65_000, 99_999, 100_000, 150_000]) {
      for (const departHours of [72, 25, 23, 10, 1.5, 0.9, 0.2]) cases.push({ price, departHours });
    }
    for (const c of cases) {
      const departure = new Date(now.getTime() + c.departHours * 3_600_000);
      const closes = new Date(departure.getTime() - 3_600_000);
      const [row] = await sql<{ tier: string; fee_paise: number; refund_paise: number; forfeited_paise: number }>(
        'select * from private.seat_cancellation($1, $2, $3, $4)',
        [c.price, departure, closes, now],
      );
      const q = quoteSeatCancellation({ seatPricePaise: c.price, departureAt: departure, bookingClosesAt: closes, now, settings });
      expect(row, JSON.stringify(c)).toEqual({ tier: q.tier, fee_paise: q.feePaise, refund_paise: q.refundPaise, forfeited_paise: q.forfeitedPaise });
    }
  });

  it('refunds everything well before departure and frees the seats', async () => {
    const t = await setup({ departureAt: hoursFromNow(72) });
    const passenger = await createUser();
    const id = await paidBooking(passenger, t, ['2A', '2B']);

    const quote = await as(user(passenger), async (c) => (await c.query('select seat_code, tier, fee_paise, refund_paise from public.cancellation_quote($1)', [id])).rows);
    expect(quote).toEqual([
      { seat_code: '2A', tier: 'free', fee_paise: 0, refund_paise: 65_000 },
      { seat_code: '2B', tier: 'free', fee_paise: 0, refund_paise: 65_000 },
    ]);
    expect(await as(user(await createUser()), async (c) => (await c.query('select * from public.cancellation_quote($1)', [id])).rowCount)).toBe(0);

    const [result] = await sql<{ refund_id: string; refund_paise: number }>('select * from public.booking_cancel($1, $2)', [id, passenger]);
    expect(result!.refund_paise).toBe(130_000);
    expect(await booking(id)).toMatchObject({ status: 'cancelled', refund_paise: 130_000, cancellation_fee_paise: 0 });
    const [refund] = await sql<{ reason: string; amount_paise: number }>('select reason, amount_paise from public.refunds where id = $1', [result!.refund_id]);
    expect(refund).toEqual({ reason: 'passenger_cancellation', amount_paise: 130_000 });

    // The seats can be held again straight away.
    await hold(await createUser(), t, ['2A', '2B']);
  });

  it('keeps 10% of each seat, at most ₹100, inside 24 hours', async () => {
    const t = await setup({ departureAt: hoursFromNow(10) });
    const passenger = await createUser();
    const id = await paidBooking(passenger, t, ['1A', '2A']);
    const [result] = await sql<{ refund_paise: number }>('select * from public.booking_cancel($1, $2)', [id, passenger]);
    // 10% of ₹650 is ₹65 for each seat.
    expect(result!.refund_paise).toBe(130_000 - 6_500 * 2);
    expect(await booking(id)).toMatchObject({ cancellation_fee_paise: 13_000 });
  });

  it('says why a booking cannot be cancelled', async () => {
    const t = await setup();
    const passenger = await createUser();
    const held = await hold(passenger, t, ['2A']);
    expect(await refusal(sql('select * from public.booking_cancel($1, $2)', [held, passenger]))).toEqual({
      code: RT,
      message: 'These seats are not paid for yet. Let them go instead.',
    });
    expect(await refusal(sql('select * from public.booking_cancel($1, $2)', [held, await createUser()]))).toEqual({
      code: RT,
      message: 'This booking is not one of yours.',
    });
  });
});

describe('the driver cancels a trip', () => {
  it('refunds every passenger in full, lets holds go, and closes the trip', async () => {
    const t = await setup({ departureAt: hoursFromNow(5) });
    const paid = await paidBooking(await createUser(), t, ['2A']);
    const held = await hold(await createUser(), t, ['3A']);

    const rows = await sql<{ booking_id: string; refund_paise: number }>(
      'select booking_id, refund_paise from public.trip_cancel($1, $2, $3)',
      [t.trip, t.driver, 'The vehicle broke down'],
    );
    expect(rows).toEqual([{ booking_id: paid, refund_paise: 65_000 }]);
    expect(await booking(paid)).toMatchObject({ status: 'cancelled', refund_paise: 65_000, cancellation_fee_paise: 0 });
    expect((await booking(held)).status).toBe('expired');
    const [trip] = await sql<{ status: string; cancel_reason: string }>('select status, cancel_reason from public.trips where id = $1', [t.trip]);
    expect(trip).toEqual({ status: 'cancelled', cancel_reason: 'The vehicle broke down' });

    expect((await refusal(hold(await createUser(), t, ['2C']))).message).toBe('Bookings for this trip have closed.');
  });

  it('is only for the trip\'s own driver, with a reason, and only once', async () => {
    const t = await setup();
    expect(await refusal(sql('select * from public.trip_cancel($1, $2, $3)', [t.trip, await createUser(), 'No reason at all']))).toEqual({
      code: RT,
      message: 'This trip is not one of yours.',
    });
    expect((await refusal(sql('select * from public.trip_cancel($1, $2, $3)', [t.trip, t.driver, ' ']))).message).toBe(
      'Tell passengers why the trip is cancelled (at least 5 characters).',
    );
    await sql('select * from public.trip_cancel($1, $2, $3)', [t.trip, t.driver, 'Family emergency']);
    expect((await refusal(sql('select * from public.trip_cancel($1, $2, $3)', [t.trip, t.driver, 'Family emergency']))).message).toBe(
      'A trip that has started, ended or been cancelled cannot be cancelled.',
    );
  });

  it('refunds a payment that arrives after the trip was cancelled', async () => {
    const t = await setup();
    const id = await hold(await createUser(), t, ['2A']);
    const orderId = await order(id);
    await sql('select * from public.trip_cancel($1, $2, $3)', [t.trip, t.driver, 'Road closed by landslide']);
    expect(await confirm(orderId)).toMatchObject({ outcome: 'seats_lost', refund_paise: 65_000 });
  });
});

describe('who may call the payment functions', () => {
  it('only the server: app clients are refused', async () => {
    const passenger = await createUser();
    for (const call of [
      `select * from public.payment_prepare(gen_random_uuid(), gen_random_uuid())`,
      `select public.payment_record_order(gen_random_uuid(), 'order_x', 100)`,
      `select * from public.payment_confirm('order_x', 'pay_x', 100)`,
      `select * from public.booking_cancel(gen_random_uuid(), gen_random_uuid())`,
      `select * from public.trip_cancel(gen_random_uuid(), gen_random_uuid(), 'reason here')`,
      `select public.refund_record(gen_random_uuid(), 'rfnd_x', 'processed')`,
    ]) {
      const err = await pgError(as(user(passenger), (c) => c.query(call)));
      expect(err.code, call).toBe(ERR.insufficientPrivilege);
    }
  });

  it('records each webhook delivery once', async () => {
    const id = `evt_${Date.now()}`;
    const first = await sql<{ fresh: boolean }>(`select public.payment_event_record($1, 'payment.captured', '{}') as fresh`, [id]);
    const again = await sql<{ fresh: boolean }>(`select public.payment_event_record($1, 'payment.captured', '{}') as fresh`, [id]);
    expect([first[0]!.fresh, again[0]!.fresh]).toEqual([true, false]);
  });
});


describe('what staff see (D67, D73)', () => {
  it('lists accounts holding seats without paying, and refunds to send by hand, to admins only', async () => {
    const t = await setup();
    const squatter = await createUser('Hold Often');
    for (let i = 0; i < 3; i += 1) await lapse(await hold(squatter, t, ['2A']), '7 hours');
    const paidId = await paidBooking(await createUser('Refund Waiting'), t, ['3C']);
    const [cancel] = await sql<{ refund_id: string }>('select refund_id from public.booking_cancel($1, (select passenger_id from public.bookings where id = $1))', [paidId]);
    await sql(`select public.refund_record($1, null, 'failed', 'Could not be sent automatically: test')`, [cancel!.refund_id]);

    const { createAdmin } = await import('./support/fixtures.ts');
    const admin = await createAdmin();
    await as(user(admin), async (c) => {
      const holders = (await c.query('select passenger_id, unpaid_holds, trips from public.unpaid_hold_accounts(7)')).rows;
      expect(holders).toContainEqual({ passenger_id: squatter, unpaid_holds: 3, trips: 1 });
      const refunds = (await c.query('select refund_id, status, note from public.refunds_needing_attention()')).rows;
      // Razorpay's answer is added to the refund's own note, which is kept (D87).
      expect(refunds).toContainEqual({ refund_id: cancel!.refund_id, status: 'failed', note: 'Cancelled by the passenger · Could not be sent automatically: test' });
    });
    await as(user(squatter), async (c) => {
      expect((await c.query('select * from public.unpaid_hold_accounts(7)')).rowCount).toBe(0);
      expect((await c.query('select * from public.refunds_needing_attention()')).rowCount).toBe(0);
    });
  });
});
