/**
 * Phase 8: weekly payouts (rule 9, D30, D99), refunds staff take from the
 * driver when the driver was at fault (D87, D100), bank details and the
 * driver's Earnings.
 *
 * Ledger entries are written as the owner with the time they would have had,
 * so a week can be "last week" without waiting for one.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERR, as, closeDb, pgError, sql, user } from './support/db.ts';
import { createAdmin, createApprovedDriver, createTrip, createUser, createVehicle, tripSeats, tripStop } from './support/fixtures.ts';

afterAll(closeDb);

const RT = 'RT001';
let admin: string;
let weekEnd: string; // the Sunday that ended last week, YYYY-MM-DD
let weekBefore: string;

beforeAll(async () => {
  admin = await createAdmin();
  const [row] = await sql<{ end: string; before: string }>(
    `select to_char(private.last_week_end(), 'YYYY-MM-DD') as end, to_char(private.last_week_end() - 7, 'YYYY-MM-DD') as before`,
  );
  weekEnd = row!.end;
  weekBefore = row!.before;
});

async function refusal(promise: Promise<unknown>) {
  const err = await pgError(promise);
  return { code: err.code, message: err.message };
}

async function asUser<Row extends Record<string, unknown> = Record<string, unknown>>(userId: string, text: string, values: unknown[] = []): Promise<Row[]> {
  return as(user(userId), async (c) => (await c.query<Row>(text, values)).rows, { commit: true });
}

/** A ledger entry dated `daysBefore` days before the Sunday `weekEndDate`, at noon India time. */
async function entry(driver: string, type: string, paise: number, weekEndDate: string, daysBefore = 2, note: string | null = null): Promise<number> {
  const [row] = await sql<{ id: number }>(
    `insert into public.ledger_entries (driver_id, entry_type, amount_paise, note, created_at)
     values ($1, $2, $3, $4, (($5::date - $6::integer) + time '12:00') at time zone 'Asia/Kolkata') returning id`,
    [driver, type, paise, note, weekEndDate, daysBefore],
  );
  return row!.id;
}

async function prepare(week: string | null = null): Promise<number> {
  const [row] = await asUser<{ n: number }>(admin, 'select public.payouts_prepare($1::date) as n', [week]);
  return row!.n;
}

async function payoutsOf(driver: string) {
  return sql<{ id: string; status: string; amount_paise: number; period_start: string; period_end: string; entries: number }>(
    `select p.id, p.status, p.amount_paise, to_char(p.period_start, 'YYYY-MM-DD') as period_start,
            to_char(p.period_end, 'YYYY-MM-DD') as period_end,
            (select count(*) from public.payout_items i where i.payout_id = p.id)::integer as entries
     from public.payouts p where p.driver_id = $1 order by p.period_end`,
    [driver],
  );
}

async function earnings(driver: string) {
  const [row] = await asUser<{ e: { unsettled_paise: number; pending_paise: number; paid_total_paise: number; entries: { entry_type: string; amount_paise: number; note: string | null }[]; payouts: { status: string; bank_reference: string | null }[] } }>(
    driver,
    'select public.my_earnings() as e',
  );
  return row!.e;
}

describe('preparing the week\'s payouts (rule 9, D99)', () => {
  it('pays each driver what last week\'s entries add up to, and leaves this week for next time', async () => {
    const driver = await createApprovedDriver();
    await entry(driver, 'trip_fare', 50000, weekEnd, 3);
    await entry(driver, 'commission', -5000, weekEnd, 3);
    await entry(driver, 'trip_fare', 20000, weekEnd, -2); // this week: not yet

    expect(await prepare()).toBeGreaterThanOrEqual(1);
    const [payout, ...rest] = await payoutsOf(driver);
    expect(rest).toEqual([]);
    expect(payout).toMatchObject({ status: 'pending', amount_paise: 45000, period_end: weekEnd, entries: 2 });

    // Pressing it again makes nothing new.
    await prepare();
    expect(await payoutsOf(driver)).toHaveLength(1);

    const e = await earnings(driver);
    expect(e).toMatchObject({ unsettled_paise: 20000, pending_paise: 45000, paid_total_paise: 0 });
  });

  it('carries a negative balance forward and nets it against a later week', async () => {
    const driver = await createApprovedDriver();
    await entry(driver, 'adjustment', -3000, weekBefore, 1, 'Damaged seat cover');
    await prepare(weekBefore);
    expect(await payoutsOf(driver)).toEqual([]);

    await entry(driver, 'trip_fare', 40000, weekEnd, 1);
    await prepare(weekEnd);
    const [payout] = await payoutsOf(driver);
    expect(payout).toMatchObject({ amount_paise: 37000, period_end: weekEnd, entries: 2 });
  });

  it('only prepares a week that has ended, ending on a Sunday, and only for staff', async () => {
    const [row] = await sql<{ next: string; monday: string }>(
      `select to_char(private.last_week_end() + 7, 'YYYY-MM-DD') as next, to_char(private.last_week_end() + 1, 'YYYY-MM-DD') as monday`,
    );
    expect(await refusal(prepare(row!.next))).toEqual({ code: RT, message: 'That week has not ended yet.' });
    expect(await refusal(prepare(row!.monday))).toEqual({ code: RT, message: 'A payout week ends on a Sunday.' });
    expect(await refusal(asUser(await createApprovedDriver(), 'select public.payouts_prepare()'))).toEqual({
      code: RT,
      message: 'Only staff can do this.',
    });
  });
});

describe('sending a payout (D30, D99)', () => {
  async function pendingPayout() {
    const driver = await createApprovedDriver();
    await entry(driver, 'trip_fare', 30000, weekEnd);
    await entry(driver, 'commission', -3000, weekEnd);
    await prepare();
    const [payout] = await payoutsOf(driver);
    return { driver, payout: payout! };
  }

  it('records the bank reference and brings the balance down by what was sent', async () => {
    const { driver, payout } = await pendingPayout();
    expect(await refusal(asUser(admin, `select public.payout_mark_paid($1, 'abc')`, [payout.id]))).toMatchObject({ code: RT });
    await asUser(admin, `select public.payout_mark_paid($1, ' UTR412345678901 ')`, [payout.id]);

    const [row] = await sql<{ status: string; bank_reference: string; paid_by: string; paid: boolean }>(
      'select status, bank_reference, paid_by, paid_at is not null as paid from public.payouts where id = $1',
      [payout.id],
    );
    expect(row).toEqual({ status: 'paid', bank_reference: 'UTR412345678901', paid_by: admin, paid: true });

    const e = await earnings(driver);
    expect(e).toMatchObject({ unsettled_paise: 0, pending_paise: 0, paid_total_paise: 27000 });
    expect(e.entries[0]).toMatchObject({ entry_type: 'payout', amount_paise: -27000 });
    expect(e.payouts[0]).toMatchObject({ status: 'paid', bank_reference: 'UTR412345678901' });

    expect(await refusal(asUser(admin, `select public.payout_mark_paid($1, 'UTR412345678901')`, [payout.id]))).toEqual({
      code: RT,
      message: 'Only a payout waiting to be sent can be marked paid.',
    });
  });

  it('releases a failed payout\'s entries for the next run, with the reason', async () => {
    const { driver, payout } = await pendingPayout();
    expect(await refusal(asUser(admin, `select public.payout_release($1, true, 'no')`, [payout.id]))).toMatchObject({ code: RT });
    await asUser(admin, `select public.payout_release($1, true, 'The bank returned it: wrong IFSC')`, [payout.id]);

    const [after] = await payoutsOf(driver);
    expect(after).toMatchObject({ status: 'failed', entries: 0 });
    const e = await earnings(driver);
    expect(e).toMatchObject({ unsettled_paise: 27000, pending_paise: 0 });

    // The same week is not prepared again for this driver; next week's run pays it.
    await prepare();
    expect(await payoutsOf(driver)).toHaveLength(1);
  });

  it('lets only staff send or stop payouts', async () => {
    const { driver, payout } = await pendingPayout();
    expect(await refusal(asUser(driver, `select public.payout_mark_paid($1, 'UTR412345678901')`, [payout.id]))).toMatchObject({ code: RT });
    expect(await refusal(asUser(driver, `select public.payout_release($1, false, 'Hold it please')`, [payout.id]))).toMatchObject({ code: RT });
    // Clients still cannot write payouts or the ledger themselves (D31).
    expect((await pgError(asUser(driver, `update public.payouts set status = 'paid' where id = $1`, [payout.id]))).code).toBe(
      ERR.insufficientPrivilege,
    );
  });
});

describe('the Payouts page and Earnings (D99)', () => {
  it('shows staff where to send each payout and what drivers are owed', async () => {
    const driver = await createApprovedDriver('Kamal Negi');
    await sql(
      `insert into public.driver_payout_accounts (driver_id, account_holder_name, bank_account_number, ifsc) values ($1, 'Kamal Negi', '123456789012', 'SBIN0001234')`,
      [driver],
    );
    await entry(driver, 'trip_fare', 10000, weekEnd);
    await prepare();

    const [row] = await asUser<{ v: { week_end: string; week_prepared: boolean; payouts: Record<string, unknown>[]; balances: unknown[] } }>(
      admin,
      'select public.payouts_admin_view() as v',
    );
    expect(row!.v).toMatchObject({ week_end: weekEnd, week_prepared: true });
    expect(row!.v.payouts.find((p) => p.driver_id === driver)).toMatchObject({
      driver_name: 'Kamal Negi',
      amount_paise: 10000,
      status: 'pending',
      bank_account_number: '123456789012',
      ifsc: 'SBIN0001234',
      entries: 1,
    });
    expect(await refusal(asUser(driver, 'select public.payouts_admin_view()'))).toMatchObject({ code: RT });
  });

  it('shows a driver only their own earnings, and nobody else any', async () => {
    const driver = await createApprovedDriver();
    const other = await createApprovedDriver();
    await entry(other, 'trip_fare', 99900, weekEnd);
    expect(await earnings(driver)).toEqual({ unsettled_paise: 0, pending_paise: 0, paid_total_paise: 0, entries: [], payouts: [] });
    expect(await refusal(asUser(await createUser(), 'select public.my_earnings()'))).toEqual({ code: RT, message: 'Only drivers have earnings.' });
  });

  it('counts payouts waiting to be sent on the overview', async () => {
    const [row] = await asUser<{ o: Record<string, unknown> }>(admin, 'select public.ops_overview() as o');
    expect(row!.o).toHaveProperty('payouts_to_send');
    expect(row!.o).toHaveProperty('payouts_to_send_paise');
    expect(row!.o).toHaveProperty('payout_week_prepared');
  });
});

describe('bank details (D99)', () => {
  it('needs a real account number with its IFSC, or a UPI ID, and logs every change', async () => {
    const driver = await createApprovedDriver();
    const add = (account: string | null, ifsc: string | null, upi: string | null) =>
      asUser(driver, 'insert into public.driver_payout_accounts (driver_id, account_holder_name, bank_account_number, ifsc, upi_vpa) values ($1, $2, $3, $4, $5)', [
        driver,
        'Ravi Kumar',
        account,
        ifsc,
        upi,
      ]);
    expect((await pgError(add('12AB', 'SBIN0001234', null))).code).toBe(ERR.checkViolation);
    expect((await pgError(add('123456789012', null, null))).code).toBe(ERR.checkViolation);
    expect((await pgError(add(null, null, 'not-a-upi'))).code).toBe(ERR.checkViolation);
    await add(null, null, 'ravi.kumar@okaxis');
    await asUser(driver, `update public.driver_payout_accounts set bank_account_number = '123456789012', ifsc = 'HDFC0000123' where driver_id = $1`, [driver]);

    const log = await sql<{ action: string; actor_id: string; before: unknown; after: unknown }>(
      `select action, actor_id, before, after from public.audit_log where entity = 'driver_payout_accounts' and entity_id = $1 order by id`,
      [driver],
    );
    expect(log).toEqual([
      { action: 'payout_account.added', actor_id: driver, before: null, after: null },
      { action: 'payout_account.changed', actor_id: driver, before: null, after: null },
    ]);
  });
});

describe('refunds taken from the driver when the driver was at fault (D87, D100)', () => {
  async function paidBooking() {
    const driver = await createApprovedDriver();
    const trip = await createTrip(driver, await createVehicle(driver));
    const seats = await tripSeats(trip);
    const passenger = await createUser();
    const [{ id }] = await asUser<{ id: string }>(passenger, 'select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
      trip,
      await tripStop(trip, 'haldwani-bus-stand'),
      await tripStop(trip, 'anand-vihar-isbt'),
      JSON.stringify([{ seat_id: seats.find((s) => s.seat_code === '2A')!.id, name: 'Asha Rawat', gender: 'female' }]),
    ]) as [{ id: string }];
    const [b] = await sql<{ total_paise: number }>('select total_paise from public.bookings where id = $1', [id]);
    const order = `order_${randomUUID()}`;
    await sql('select public.payment_record_order($1, $2, $3)', [id, order, b!.total_paise]);
    await sql('select * from public.payment_confirm($1, $2, $3)', [order, `pay_${order}`, b!.total_paise]);
    return { driver, trip, booking: id };
  }

  it('deducts the refund from the driver\'s earnings, with the reason they will see', async () => {
    const { driver, trip, booking } = await paidBooking();
    const [{ id: refund }] = await sql<{ id: string }>('select public.refund_by_staff($1, 15000, $2, $3, true) as id', [
      booking,
      'Driver did not come to the pickup',
      admin,
    ]) as [{ id: string }];

    const rows = await sql('select entry_type, amount_paise, trip_id, refund_id, note, created_by from public.ledger_entries where driver_id = $1', [driver]);
    expect(rows).toEqual([
      {
        entry_type: 'refund_reversal',
        amount_paise: -15000,
        trip_id: trip,
        refund_id: refund,
        note: 'Driver at fault: Driver did not come to the pickup',
        created_by: admin,
      },
    ]);
    const e = await earnings(driver);
    expect(e.unsettled_paise).toBe(-15000);
    expect(e.entries[0]).toMatchObject({ entry_type: 'refund_reversal', note: 'Driver at fault: Driver did not come to the pickup' });
  });

  it('leaves the driver\'s earnings alone by default', async () => {
    const { driver, booking } = await paidBooking();
    await sql('select public.refund_by_staff($1, 5000, $2, $3)', [booking, 'Goodwill for the delay', admin]);
    expect(await sql('select id from public.ledger_entries where driver_id = $1', [driver])).toEqual([]);
  });
});
