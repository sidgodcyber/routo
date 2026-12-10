/**
 * Phase 8: complaints raised and followed in the apps (D84, D102). Staff
 * notes stay with staff; a complaint can only name the person's own booking
 * or trip.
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

async function paidBooking() {
  const driver = await createApprovedDriver('Mohan Bisht');
  const trip = await createTrip(driver, await createVehicle(driver));
  const seats = await tripSeats(trip);
  const passenger = await createUser('Asha Rawat');
  const [{ id }] = await rpc<{ id: string }>(passenger, 'select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
    trip,
    await tripStop(trip, 'haldwani-bus-stand'),
    await tripStop(trip, 'anand-vihar-isbt'),
    JSON.stringify([{ seat_id: seats.find((s) => s.seat_code === '2A')!.id, name: 'Asha Rawat', gender: 'female' }]),
  ]) as [{ id: string }];
  const [b] = await sql<{ total_paise: number; code: string }>('select total_paise, code from public.bookings where id = $1', [id]);
  const order = `order_${randomUUID()}`;
  await sql('select public.payment_record_order($1, $2, $3)', [id, order, b!.total_paise]);
  await sql('select * from public.payment_confirm($1, $2, $3)', [order, `pay_${order}`, b!.total_paise]);
  return { driver, trip, passenger, booking: id, code: b!.code };
}

type Mine = { id: string; category: string; status: string; resolution: string | null; booking_code: string | null; trip_label: string | null; respond_by: Date };

describe('complaints in the apps (D102)', () => {
  it('lets a passenger complain about their booking and follow it to the decision', async () => {
    const t = await paidBooking();
    const [{ id }] = await rpc<{ id: string }>(t.passenger, 'select public.complaint_raise($1, $2, $3) as id', [
      t.booking,
      'delay_or_no_show',
      '  The car reached the bus stand forty minutes late.  ',
    ]) as [{ id: string }];

    const [row] = await sql<{ trip_id: string; description: string }>('select trip_id, description from public.complaints where id = $1', [id]);
    expect(row).toEqual({ trip_id: t.trip, description: 'The car reached the bus stand forty minutes late.' });

    let [mine] = await rpc<Mine>(t.passenger, 'select * from public.my_complaints()');
    expect(mine).toMatchObject({ id, category: 'delay_or_no_show', status: 'open', resolution: null, booking_code: t.code, trip_label: 'Haldwani to Delhi' });
    expect(mine!.respond_by.getTime() - Date.now()).toBeGreaterThan(47 * 3_600_000);

    // Staff take it, write a note for themselves, then close it with the decision.
    const admin = await createAdmin();
    await rpc(admin, `update public.complaints set status = 'in_review', assigned_to = $2 where id = $1`, [id, admin]);
    await rpc(admin, 'insert into public.complaint_events (complaint_id, actor_id, note) values ($1, $2, $3)', [id, admin, 'Driver says traffic at Rampur.']);
    [mine] = await rpc<Mine>(t.passenger, 'select * from public.my_complaints()');
    expect(mine).toMatchObject({ status: 'in_review', resolution: null });

    await rpc(admin, `update public.complaints set status = 'resolved', resolution = $2 where id = $1`, [id, 'We refunded ₹100 for the delay.']);
    [mine] = await rpc<Mine>(t.passenger, 'select * from public.my_complaints()');
    expect(mine).toMatchObject({ status: 'resolved', resolution: 'We refunded ₹100 for the delay.' });

    // Staff notes stay with staff.
    expect(await rpc(t.passenger, 'select note from public.complaint_events where complaint_id = $1', [id])).toEqual([]);
  });

  it('lets the driver complain about a booking on their trip', async () => {
    const t = await paidBooking();
    await rpc(t.driver, 'select public.complaint_raise($1, $2, $3)', [t.booking, 'passenger_behaviour', 'The passenger smoked in the car twice.']);
    const [mine] = await rpc<Mine>(t.driver, 'select * from public.my_complaints()');
    expect(mine).toMatchObject({ category: 'passenger_behaviour', booking_code: t.code });
    // The passenger does not see a complaint about them.
    expect(await rpc(t.passenger, 'select * from public.my_complaints()')).toEqual([]);
  });

  it('refuses a stranger\'s booking, too little detail, and a second open complaint', async () => {
    const t = await paidBooking();
    expect(await refusal(rpc(await createUser(), 'select public.complaint_raise($1, $2, $3)', [t.booking, 'other', 'Not my booking at all.']))).toEqual({
      code: RT,
      message: 'This booking is not one of yours.',
    });
    expect(await refusal(rpc(t.passenger, 'select public.complaint_raise($1, $2, $3)', [t.booking, 'other', 'Bad']))).toEqual({
      code: RT,
      message: 'Tell us what happened (at least 10 characters).',
    });
    await rpc(t.passenger, 'select public.complaint_raise($1, $2, $3)', [t.booking, 'other', 'The AC did not work at all.']);
    expect(await refusal(rpc(t.passenger, 'select public.complaint_raise($1, $2, $3)', [t.booking, 'other', 'The AC did not work at all.']))).toEqual({
      code: RT,
      message: 'You already have an open complaint about this booking. We will reply to that one.',
    });
  });

  it('cannot name a trip the person did not ride or drive', async () => {
    const t = await paidBooking();
    const stranger = await createUser();
    const err = await pgError(
      rpc(stranger, `insert into public.complaints (raised_by, trip_id, category, description) values ($1, $2, 'other', 'About a trip I was never on.')`, [
        stranger,
        t.trip,
      ]),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });
});
