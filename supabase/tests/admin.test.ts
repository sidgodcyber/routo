/**
 * Phase 7: the admin dashboard's database side. SOS texts to on-call staff
 * with a backup (D81, D82), the overview, complaints, hubs and routes,
 * looking up bookings and trips, refunds staff send or decide on, and the
 * settings history (D83 to D88).
 *
 * Time is moved by changing created_at as the owner, as the cron job would
 * find it later.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { ERR, as, closeDb, db, pgError, sql, user } from './support/db.ts';
import { type Exec, createAdmin, createApprovedDriver, createTrip, createUser, createVehicle, hubId, onClient, routeId, tripSeats, tripStop } from './support/fixtures.ts';

afterAll(closeDb);

const RT = 'RT001';
let orderCounter = 0;

async function refusal(promise: Promise<unknown>) {
  const err = await pgError(promise);
  return { code: err.code, message: err.message };
}

/** Runs one statement as a signed-in user and returns its rows. */
async function asUser<Row extends Record<string, unknown> = Record<string, unknown>>(userId: string, text: string, values: unknown[] = []): Promise<Row[]> {
  return as(user(userId), async (c) => (await c.query<Row>(text, values)).rows, { commit: true });
}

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

/** A booking held and paid for, as the payments function records it. */
async function paidBooking(passenger: string, t: Setup, codes: string[]): Promise<{ id: string; code: string; total: number }> {
  const [{ id }] = await asUser<{ id: string }>(passenger, 'select public.hold_seats($1, $2, $3, $4::jsonb) as id', [
    t.trip,
    t.pickup,
    t.drop,
    JSON.stringify(codes.map((c) => ({ seat_id: t.seatId(c), name: 'Asha Rawat', gender: 'female' }))),
  ]) as [{ id: string }];
  const [b] = await sql<{ code: string; total_paise: number }>('select code, total_paise from public.bookings where id = $1', [id]);
  const orderId = `order_admin_${++orderCounter}_${Date.now()}`;
  await sql('select public.payment_record_order($1, $2, $3)', [id, orderId, b!.total_paise]);
  await sql('select * from public.payment_confirm($1, $2, $3, $4)', [orderId, `pay_${orderId}`, b!.total_paise, 'upi']);
  return { id, code: b!.code, total: b!.total_paise };
}

async function setContacts(contacts: { oncall?: string | null; backup?: string | null }) {
  await sql(
    `update public.alert_contacts set oncall_name = $1, oncall_phone = $2, backup_name = $3, backup_phone = $4`,
    [
      contacts.oncall ? 'Neha (on call)' : null,
      contacts.oncall ?? null,
      contacts.backup ? 'Vikram (backup)' : null,
      contacts.backup ?? null,
    ],
  );
}

async function raiseSos(passenger: string, bookingId: string | null = null): Promise<string> {
  const [row] = await asUser<{ id: string }>(passenger, 'select public.sos_raise($1, 29.21, 79.51, $2) as id', [bookingId, 'Driver is unwell']);
  return row!.id;
}

async function texts(alertId: string) {
  return sql<{ purpose: string; status: string; to_phone: string | null; body: string; error: string | null; attempts: number }>(
    'select purpose, status, to_phone, body, error, attempts from public.sms_messages where sos_alert_id = $1 order by created_at',
    [alertId],
  );
}

describe('SOS texts to on-call staff (D81, D82)', () => {
  it('queues a text to the on-call number at once, saying who, which trip and where', async () => {
    await setContacts({ oncall: '919999900011', backup: '919999900012' });
    const t = await setup();
    const passenger = await createUser('Asha Rawat');
    const booking = await paidBooking(passenger, t, ['2A']);
    const alert = await raiseSos(passenger, booking.id);

    const [text] = await texts(alert);
    expect(text).toMatchObject({ purpose: 'sos_oncall', status: 'queued', to_phone: '919999900011', error: null });
    expect(text!.body).toMatch(/^Routo SOS\. \d\d:\d\d: Asha Rawat \+91 \d{5} \d{5}, Haldwani to Delhi, UK04[A-Z]{2}\d{4}, driver Mohan Bisht \+91 /);
    expect(text!.body).toContain('Map: https://www.openstreetmap.org/?mlat=29.21000&mlon=79.51000');
    expect(text!.body.length).toBeLessThanOrEqual(320);
  });

  it('keeps the alert, and records why nobody was texted, when no on-call number is set', async () => {
    await setContacts({});
    const passenger = await createUser();
    const alert = await raiseSos(passenger);
    expect(await texts(alert)).toMatchObject([{ purpose: 'sos_oncall', status: 'not_sent', to_phone: null, error: 'No on-call number is set.' }]);
    const [row] = await sql<{ status: string }>('select status from public.sos_alerts where id = $1', [alert]);
    expect(row!.status).toBe('open');
  });

  it('texts the backup once if nobody taps "I\'m on it" within the wait', async () => {
    await setContacts({ oncall: '919999900011', backup: '919999900012' });
    const passenger = await createUser();
    const alert = await raiseSos(passenger);

    await sql('select private.sos_escalate()');
    expect((await texts(alert)).map((m) => m.purpose)).toEqual(['sos_oncall']);

    await sql(`update public.sos_alerts set created_at = now() - interval '2 minutes 1 second' where id = $1`, [alert]);
    await sql('select private.sos_escalate()');
    await sql('select private.sos_escalate()');
    const sent = await texts(alert);
    expect(sent.map((m) => [m.purpose, m.status, m.to_phone])).toEqual([
      ['sos_oncall', 'queued', '919999900011'],
      ['sos_backup', 'queued', '919999900012'],
    ]);
    expect(sent[1]!.body).toMatch(/^Routo SOS, nobody has picked it up yet\. /);
  });

  it('does not text the backup once someone is on it, or for an alert over an hour old', async () => {
    await setContacts({ oncall: '919999900011', backup: '919999900012' });
    const admin = await createAdmin();
    const passenger = await createUser();
    const picked = await raiseSos(passenger);
    await asUser(admin, `update public.sos_alerts set status = 'acknowledged', acknowledged_by = $2, acknowledged_at = now() where id = $1`, [picked, admin]);
    const old = await raiseSos(passenger);
    await sql(`update public.sos_alerts set created_at = now() - interval '3 minutes' where id = $1`, [picked]);
    await sql(`update public.sos_alerts set created_at = now() - interval '61 minutes' where id = $1`, [old]);

    await sql('select private.sos_escalate()');
    expect((await texts(picked)).map((m) => m.purpose)).toEqual(['sos_oncall']);
    expect((await texts(old)).map((m) => m.purpose)).toEqual(['sos_oncall']);
  });

  it('follows the wait set by staff', async () => {
    await setContacts({ oncall: '919999900011', backup: '919999900012' });
    await sql('update public.platform_settings set sos_backup_after_minutes = 5');
    try {
      const alert = await raiseSos(await createUser());
      await sql(`update public.sos_alerts set created_at = now() - interval '3 minutes' where id = $1`, [alert]);
      await sql('select private.sos_escalate()');
      expect(await texts(alert)).toHaveLength(1);
      await sql(`update public.sos_alerts set created_at = now() - interval '5 minutes 1 second' where id = $1`, [alert]);
      await sql('select private.sos_escalate()');
      expect(await texts(alert)).toHaveLength(2);
    } finally {
      await sql('update public.platform_settings set sos_backup_after_minutes = 2');
    }
  });

  it('hands each queued text to one sender once, retries an outage, and gives up after three tries', async () => {
    await setContacts({ oncall: '919999900011' });
    const alert = await raiseSos(await createUser());
    const [{ id }] = await sql<{ id: string }>('select id from public.sms_messages where sos_alert_id = $1', [alert]) as [{ id: string }];
    const claim = async () => (await sql<{ id: string }>('select id from public.sms_claim(100)')).map((r) => r.id);
    const status = async () => (await sql<{ status: string; attempts: number }>('select status, attempts from public.sms_messages where id = $1', [id]))[0]!;

    const [first, second] = await Promise.all([claim(), claim()]);
    expect([...first!, ...second!].filter((x) => x === id)).toHaveLength(1);
    expect(await status()).toEqual({ status: 'sending', attempts: 1 });

    await sql(`select public.sms_report($1, 'retry', 'fake', null, 'Provider down')`, [id]);
    expect(await status()).toEqual({ status: 'queued', attempts: 1 });
    expect(await claim()).not.toContain(id); // waits before the next try

    for (let attempt = 2; attempt <= 3; attempt += 1) {
      await sql('update public.sms_messages set next_attempt_at = now() where id = $1', [id]);
      expect(await claim()).toContain(id);
      await sql(`select public.sms_report($1, 'retry', 'fake', null, 'Provider down')`, [id]);
    }
    expect(await status()).toEqual({ status: 'failed', attempts: 3 });
  });

  it('records a text as sent with the provider reference', async () => {
    await setContacts({ oncall: '919999900011' });
    const alert = await raiseSos(await createUser());
    const [{ id }] = await sql<{ id: string }>('select id from public.sms_messages where sos_alert_id = $1', [alert]) as [{ id: string }];
    await sql('select public.sms_claim(100)');
    await sql(`select public.sms_report($1, 'sent', 'msg91', 'ref-123', null)`, [id]);
    const [row] = await sql<{ status: string; provider_ref: string; sent_at: Date | null }>('select status, provider_ref, sent_at from public.sms_messages where id = $1', [id]);
    expect(row).toMatchObject({ status: 'sent', provider_ref: 'ref-123' });
    expect(row!.sent_at).not.toBeNull();
  });

  it('sends texts stuck mid-send back to the queue', async () => {
    await setContacts({ oncall: '919999900011' });
    const alert = await raiseSos(await createUser());
    await sql('select public.sms_claim(100)');
    await sql(`update public.sms_messages set claimed_at = now() - interval '3 minutes' where sos_alert_id = $1 and status = 'sending'`, [alert]);
    await sql('select private.sms_tick()');
    expect((await texts(alert))[0]!.status).toBe('queued');
  });

  it('lets only the service role claim or report texts, and only staff read them', async () => {
    const passenger = await createUser();
    const admin = await createAdmin();
    expect((await pgError(asUser(passenger, 'select * from public.sms_claim(1)'))).code).toBe(ERR.insufficientPrivilege);
    expect((await pgError(asUser(admin, 'select * from public.sms_claim(1)'))).code).toBe(ERR.insufficientPrivilege);
    const alert = await raiseSos(passenger);
    expect(await asUser(passenger, 'select id from public.sms_messages where sos_alert_id = $1', [alert])).toEqual([]);
    expect(await asUser(admin, 'select id from public.sms_messages where sos_alert_id = $1', [alert])).toHaveLength(1);
    expect((await pgError(asUser(passenger, `update public.sms_messages set status = 'sent' where sos_alert_id = $1`, [alert]))).code).toBe(
      ERR.insufficientPrivilege,
    );
  });
});

describe('the on-call contacts (D82)', () => {
  it('are read and changed by staff only, and logged without the numbers', async () => {
    const passenger = await createUser();
    const admin = await createAdmin();
    expect(await asUser(passenger, 'select oncall_phone from public.alert_contacts')).toEqual([]);
    expect(await asUser(passenger, `update public.alert_contacts set oncall_phone = '919999900099' returning id`)).toEqual([]);

    await asUser(admin, `update public.alert_contacts set oncall_name = 'Neha', oncall_phone = '919999900021'`);
    const [log] = await sql<{ actor_id: string; before: unknown; after: unknown }>(
      `select actor_id, before, after from public.audit_log where action = 'settings.alert_contacts.updated' order by id desc limit 1`,
    );
    expect(log).toEqual({ actor_id: admin, before: null, after: null });
  });

  it('must be Indian mobile numbers, and the backup a different one', async () => {
    expect((await pgError(sql(`update public.alert_contacts set oncall_phone = '9999900021'`))).code).toBe(ERR.checkViolation);
    expect((await pgError(sql(`update public.alert_contacts set oncall_phone = '919999900021', backup_phone = '919999900021'`))).code).toBe(
      ERR.checkViolation,
    );
  });

  it('keep the backup wait between 1 and 30 minutes', async () => {
    expect((await pgError(sql('update public.platform_settings set sos_backup_after_minutes = 0'))).code).toBe(ERR.checkViolation);
    expect((await pgError(sql('update public.platform_settings set sos_backup_after_minutes = 31'))).code).toBe(ERR.checkViolation);
  });
});

describe('the overview (D83)', () => {
  it('counts what needs a person, for staff only', async () => {
    const admin = await createAdmin();
    const before = (await asUser<{ o: Record<string, number> }>(admin, 'select public.ops_overview() as o'))[0]!.o;
    await raiseSos(await createUser());
    const after = (await asUser<{ o: Record<string, number> }>(admin, 'select public.ops_overview() as o'))[0]!.o;
    expect(after.sos_open).toBe(before.sos_open! + 1);
    expect(Object.keys(after)).toEqual(
      expect.arrayContaining(['complaints_overdue', 'kyc_drivers', 'refunds_to_send', 'trips_today', 'oncall_set', 'texts_not_delivered']),
    );
    expect(await refusal(asUser(await createUser(), 'select public.ops_overview()'))).toEqual({ code: RT, message: 'Only Routo staff can do this.' });
  });
});

describe('complaints (D24, D84)', () => {
  async function raise(passenger: string, bookingId: string | null, description = 'The driver was 40 minutes late at the pickup.') {
    const [row] = await asUser<{ id: string }>(
      passenger,
      `insert into public.complaints (raised_by, booking_id, category, description) values ($1, $2, 'delay_or_no_show', $3) returning id`,
      [passenger, bookingId, description],
    );
    return row!.id;
  }

  it('lists open complaints by deadline, with who raised them and the booking', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const passenger = await createUser('Asha Rawat');
    const booking = await paidBooking(passenger, t, ['2A']);
    const later = await raise(passenger, booking.id);
    // The deadline is fixed when a complaint is raised, so the second one gets a shorter one.
    await sql('update public.platform_settings set complaint_response_hours = 1');
    let sooner: string;
    try {
      sooner = await raise(passenger, null, 'Charged twice for the same seat, please check.');
    } finally {
      await sql('update public.platform_settings set complaint_response_hours = 48');
    }

    const queue = await asUser<{ id: string; booking_code: string | null; trip_label: string | null; raised_by_name: string }>(admin, 'select * from public.complaint_queue(false)');
    const ids = queue.map((r) => r.id);
    expect(ids.indexOf(sooner)).toBeLessThan(ids.indexOf(later));
    expect(queue.find((r) => r.id === later)).toMatchObject({ booking_code: booking.code, trip_label: 'Haldwani to Delhi', raised_by_name: 'Asha Rawat' });
    expect(await asUser(passenger, 'select * from public.complaint_queue(false)')).toEqual([]);
  });

  it('records taking a complaint and closing it, step by step', async () => {
    const admin = await createAdmin();
    const passenger = await createUser();
    const id = await raise(passenger, null);
    await asUser(admin, `update public.complaints set status = 'in_review', assigned_to = $2 where id = $1`, [id, admin]);
    await asUser(admin, 'insert into public.complaint_events (complaint_id, actor_id, note) values ($1, $2, $3)', [id, admin, 'Called the driver.']);
    await asUser(admin, `update public.complaints set status = 'resolved', resolution = $2 where id = $1`, [id, 'Refunded ₹100 for the delay.']);

    const [{ d }] = await asUser<{ d: { status: string; first_response_at: string | null; assigned_to: string; events: { to_status: string | null; note: string | null }[] } }>(
      admin,
      'select public.complaint_detail($1) as d',
      [id],
    ) as [{ d: { status: string; first_response_at: string | null; assigned_to: string; events: { to_status: string | null; note: string | null }[] } }];
    expect(d.status).toBe('resolved');
    expect(d.first_response_at).not.toBeNull();
    expect(d.assigned_to).toBe(admin);
    expect(d.events.map((e) => [e.to_status, e.note])).toEqual([
      ['open', null],
      ['in_review', null],
      [null, 'Called the driver.'],
      ['resolved', 'Refunded ₹100 for the delay.'],
    ]);
  });

  it('lets staff write down a complaint that came by phone, for the right booking only', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const passenger = await createUser('Asha Rawat');
    const other = await createUser();
    const booking = await paidBooking(passenger, t, ['2A']);
    const [{ phone }] = await sql<{ phone: string }>('select phone from public.profiles where id = $1', [passenger]) as [{ phone: string }];
    const spoken = `+91 ${phone.slice(2, 7)} ${phone.slice(7)}`;

    const [{ id }] = await asUser<{ id: string }>(admin, `select public.complaint_log($1, $2, 'driver_behaviour', $3) as id`, [
      spoken,
      booking.code.toLowerCase(),
      'Driver was rude at the pickup, said by phone.',
    ]) as [{ id: string }];
    const [row] = await sql<{ raised_by: string; booking_id: string; trip_id: string }>('select raised_by, booking_id, trip_id from public.complaints where id = $1', [id]);
    expect(row).toEqual({ raised_by: passenger, booking_id: booking.id, trip_id: t.trip });

    const [{ phone: otherPhone }] = await sql<{ phone: string }>('select phone from public.profiles where id = $1', [other]) as [{ phone: string }];
    expect(await refusal(asUser(admin, `select public.complaint_log($1, $2, 'other', 'Something went wrong here.')`, [otherPhone, booking.code]))).toEqual({
      code: RT,
      message: `Booking ${booking.code} is not one this person made or drove.`,
    });
    expect(await refusal(asUser(admin, `select public.complaint_log('9000000000', null, 'other', 'Something went wrong here.')`))).toEqual({
      code: RT,
      message: 'No Routo account has this phone number.',
    });
    expect(await refusal(asUser(passenger, `select public.complaint_log($1, null, 'other', 'Something went wrong here.')`, [phone]))).toMatchObject({ code: RT });
  });

  it('lets the driver of a booking be the one complaining about it', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const passenger = await createUser();
    const booking = await paidBooking(passenger, t, ['2A']);
    const [{ phone }] = await sql<{ phone: string }>('select phone from public.profiles where id = $1', [t.driver]) as [{ phone: string }];
    const [{ id }] = await asUser<{ id: string }>(admin, `select public.complaint_log($1, $2, 'passenger_behaviour', 'Passenger smoked in the car.') as id`, [
      phone,
      booking.code,
    ]) as [{ id: string }];
    const [queued] = (await asUser<{ id: string; raised_by_driver: boolean }>(admin, 'select id, raised_by_driver from public.complaint_queue(false)')).filter((r) => r.id === id);
    expect(queued!.raised_by_driver).toBe(true);
  });
});

describe('hubs and routes (rule 3, D85)', () => {
  // Other test files check the seeded network exactly while these run, so
  // every change here happens in a transaction that is rolled back.
  async function rolledBack(admin: string, fn: (q: Exec, steps: Steps) => Promise<void>) {
    const c = await db().connect();
    try {
      await c.query('begin');
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: 'authenticated', sub: admin })]);
      await c.query('set local role authenticated');
      await fn(onClient(c), {
        refused: async (text, values = []) => {
          await c.query('savepoint step');
          try {
            await c.query(text, values);
          } catch (error) {
            await c.query('rollback to savepoint step');
            const e = error as { code: string; message: string };
            return { code: e.code, message: e.message };
          }
          throw new Error('expected the database to refuse this, but it succeeded');
        },
        asOwner: async () => {
          await c.query('reset role');
        },
      });
    } finally {
      await c.query('rollback');
      c.release();
    }
  }
  interface Steps {
    refused(text: string, values?: unknown[]): Promise<{ code: string; message: string }>;
    asOwner(): Promise<void>;
  }

  it('adds and edits a hub, with a slug made once from its name', async () => {
    const admin = await createAdmin();
    const [city] = await sql<{ id: string }>(`select id from public.cities where slug = 'haldwani'`);
    await rolledBack(admin, async (q, { refused }) => {
      const [{ id }] = (await q<{ id: string }>(`select public.hub_save(null, $1, 'Haldwani Bus Stand', 'Nainital Road', null, 29.22, 79.51) as id`, [city!.id])) as [
        { id: string },
      ];
      const [made] = await q<{ slug: string }>('select slug from public.hubs where id = $1', [id]);
      expect(made!.slug).toBe('haldwani-bus-stand-2');

      await q(`select public.hub_save($1, $2, 'Haldwani Bus Stand Gate 2', null, 'Gate 2', 29.2201, 79.5101)`, [id, city!.id]);
      const [edited] = await q<{ slug: string; name: string; landmark: string; address: string | null }>('select slug, name, landmark, address from public.hubs where id = $1', [id]);
      expect(edited).toEqual({ slug: 'haldwani-bus-stand-2', name: 'Haldwani Bus Stand Gate 2', landmark: 'Gate 2', address: null });

      expect(await refused(`select public.hub_save(null, $1, 'Somewhere', null, null, 51.5, -0.1)`, [city!.id])).toEqual({
        code: RT,
        message: 'The pin must be in India: latitude 6 to 38, longitude 68 to 98.',
      });
    });
    const [haldwani] = await sql<{ id: string }>(`select id from public.cities where slug = 'haldwani'`);
    expect(await refusal(asUser(await createUser(), `select public.hub_save(null, $1, 'Mine', null, null, 29.2, 79.5)`, [haldwani!.id]))).toEqual({
      code: RT,
      message: 'Only Routo staff can do this.',
    });
  });

  it('adds a city and a route between two cities, once per direction', async () => {
    const admin = await createAdmin();
    const [haldwani] = await sql<{ id: string }>(`select id from public.cities where slug = 'haldwani'`);
    await rolledBack(admin, async (q, { refused }) => {
      const [{ id: city }] = (await q<{ id: string }>(`select public.city_add('Bhimtal', 'Uttarakhand') as id`)) as [{ id: string }];
      await q('select public.route_add($1, $2, 22, 45)', [haldwani!.id, city]);
      expect(await refused('select public.route_add($1, $2, 22, 45)', [haldwani!.id, city])).toEqual({ code: RT, message: 'This route already exists.' });
      expect(await refused(`select public.city_add('BHIMTAL', 'Uttarakhand')`)).toEqual({ code: RT, message: 'BHIMTAL is already a city.' });
    });
  });

  it('puts stops in order, moves them and takes them off a route', async () => {
    const admin = await createAdmin();
    const [haldwani] = await sql<{ id: string }>(`select id from public.cities where slug = 'haldwani'`);
    const a = await hubId('haldwani-bus-stand');
    const b = await hubId('kathgodam-railway-station');
    const c = await hubId('rudrapur-bus-stand');
    await rolledBack(admin, async (q, { refused }) => {
      const [{ id: city }] = (await q<{ id: string }>(`select public.city_add('Nainital', 'Uttarakhand') as id`)) as [{ id: string }];
      const [{ id: route }] = (await q<{ id: string }>('select public.route_add($1, $2, 40, 90) as id', [haldwani!.id, city])) as [{ id: string }];
      for (const [hub, offset] of [[a, 0], [b, 15], [c, 30]] as const) {
        await q(`select public.route_stop_add($1, $2, 'pickup', $3)`, [route, hub, offset]);
      }
      const order = async () => (await q<{ hub_id: string }>(`select hub_id from public.route_hubs where route_id = $1 and kind = 'pickup' order by seq`, [route])).map((r) => r.hub_id);
      expect(await order()).toEqual([a, b, c]);

      await q('select public.route_stop_move($1, $2, true)', [route, c]);
      expect(await order()).toEqual([a, c, b]);
      await q('select public.route_stop_move($1, $2, true)', [route, a]); // already first
      expect(await order()).toEqual([a, c, b]);

      await q('select public.route_stop_remove($1, $2)', [route, a]);
      const seqs = await q<{ seq: number }>('select seq from public.route_hubs where route_id = $1 order by seq', [route]);
      expect(seqs.map((s) => s.seq)).toEqual([1, 2]);
      expect(await order()).toEqual([c, b]);
      expect(await refused(`select public.route_stop_add($1, $2, 'pickup', 0)`, [route, c])).toEqual({ code: RT, message: 'This hub is already on the route.' });
    });
  });

  it('keeps a stop trips have used, and stops new trips at a closed hub', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const route = await routeId('haldwani-delhi');
    const kathgodam = await hubId('kathgodam-railway-station');
    expect(await refusal(asUser(admin, 'select public.route_stop_remove($1, $2)', [route, kathgodam]))).toEqual({
      code: RT,
      message: 'Trips have used this stop, so it stays on the route. Close the hub to stop new trips using it.',
    });

    await rolledBack(admin, async (q, { refused, asOwner }) => {
      await q('update public.hubs set is_active = false where id = $1', [kathgodam]);
      await asOwner();
      await q('delete from public.trip_stops where trip_id = $1 and hub_id = $2', [t.trip, kathgodam]);
      expect(
        await refused(
          `insert into public.trip_stops (trip_id, route_id, hub_id, kind, seq, scheduled_at)
           select $1, $2, $3, 'pickup', 9, now() + interval '3 days'`,
          [t.trip, route, kathgodam],
        ),
      ).toEqual({ code: RT, message: 'Kathgodam Railway Station is closed for now. Choose another stop.' });
    });
  });

  it('writes every change to the audit log, with IDs only', async () => {
    const admin = await createAdmin();
    const kathgodam = await hubId('kathgodam-railway-station');
    await rolledBack(admin, async (q) => {
      await q('update public.hubs set landmark = landmark where id = $1', [kathgodam]);
      const [log] = await q<{ action: string; entity_id: string; before: unknown; after: unknown }>(
        'select action, entity_id, before, after from public.audit_log where actor_id = $1 order by id desc limit 1',
        [admin],
      );
      expect(log).toEqual({ action: 'network.hubs.updated', entity_id: kathgodam, before: null, after: null });
    });
  });
});

describe('looking up bookings and trips (D86)', () => {
  it('finds a booking by its code, the passenger\'s phone or the car\'s registration', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const passenger = await createUser('Asha Rawat');
    const booking = await paidBooking(passenger, t, ['2A', '2B']);
    const [{ phone }] = await sql<{ phone: string }>('select phone from public.profiles where id = $1', [passenger]) as [{ phone: string }];
    const [{ registration_number: reg }] = await sql<{ registration_number: string }>('select registration_number from public.vehicles where id = $1', [t.vehicle]) as [
      { registration_number: string },
    ];

    for (const query of [booking.code.toLowerCase(), phone.slice(2), `+${phone}`, reg]) {
      const found = await asUser<{ id: string; seats: number }>(admin, 'select id, seats from public.booking_search($1)', [query]);
      expect(found.find((f) => f.id === booking.id)).toEqual({ id: booking.id, seats: 2 });
    }
    expect(await asUser(admin, 'select id from public.booking_search($1)', ['RT'])).toEqual([]);
    expect(await asUser(passenger, 'select id from public.booking_search($1)', [booking.code])).toEqual([]);
  });

  it('shows a booking with its seats, payments, refunds and what can still be refunded', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const booking = await paidBooking(await createUser(), t, ['2A']);
    const [{ v }] = await asUser<{ v: { code: string; seats: unknown[]; payments: { status: string }[]; refundable_paise: number; pickup: string } }>(
      admin,
      'select public.booking_admin_view($1) as v',
      [booking.id],
    ) as [{ v: { code: string; seats: unknown[]; payments: { status: string }[]; refundable_paise: number; pickup: string } }];
    expect(v).toMatchObject({ code: booking.code, refundable_paise: booking.total, pickup: 'Haldwani Bus Stand' });
    expect(v.seats).toHaveLength(1);
    expect(v.payments.map((p) => p.status)).toEqual(['captured']);
  });

  it('lists a day\'s trips with how full they are, and shows one trip in full', async () => {
    const admin = await createAdmin();
    const t = await setup();
    await paidBooking(await createUser(), t, ['2A', '2B']);
    const [{ day }] = await sql<{ day: string }>(`select to_char((departure_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') as day from public.trips where id = $1`, [t.trip]) as [{ day: string }];
    const trips = await asUser<{ id: string; seats_booked: number; seats_total: number }>(admin, 'select id, seats_booked, seats_total from public.trips_on_day($1)', [day]);
    expect(trips.find((r) => r.id === t.trip)).toMatchObject({ seats_booked: 2 });

    const [{ v }] = await asUser<{ v: { label: string; bookings: { seats: string }[]; driver_name: string; position: unknown } }>(admin, 'select public.trip_admin_view($1) as v', [
      t.trip,
    ]) as [{ v: { label: string; bookings: { seats: string }[]; driver_name: string; position: unknown } }];
    expect(v).toMatchObject({ label: 'Haldwani to Delhi', driver_name: 'Mohan Bisht', position: null });
    expect(v.bookings.map((b) => b.seats)).toEqual(['2A, 2B']);
  });
});

describe('refunds staff send or decide on (D87)', () => {
  it('records a refund sent from the bank with its reference, only for one Razorpay did not take', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const booking = await paidBooking(await createUser(), t, ['2A']);
    const [{ id: refund }] = await sql<{ id: string }>(
      `insert into public.refunds (payment_id, booking_id, amount_paise, reason, status)
       select id, booking_id, 5000, 'admin_decision', 'failed' from public.payments where booking_id = $1 returning id`,
      [booking.id],
    ) as [{ id: string }];

    expect(await refusal(asUser(admin, `select public.refund_mark_sent($1, 'x')`, [refund]))).toMatchObject({ code: RT });
    await asUser(admin, `select public.refund_mark_sent($1, 'UTR 412345678901')`, [refund]);
    const [row] = await sql<{ status: string; note: string }>('select status, note from public.refunds where id = $1', [refund]);
    expect(row).toEqual({ status: 'processed', note: 'Sent by hand, reference UTR 412345678901.' });
    expect(await refusal(asUser(admin, `select public.refund_mark_sent($1, 'UTR 412345678901')`, [refund]))).toEqual({
      code: RT,
      message: 'Only a refund Razorpay did not take is sent by hand.',
    });
  });

  it('lets staff refund up to what was paid and not yet refunded, from Routo\'s share', async () => {
    const admin = await createAdmin();
    const t = await setup();
    const booking = await paidBooking(await createUser(), t, ['2A']);
    const ledgerBefore = await sql('select id from public.ledger_entries where driver_id = $1', [t.driver]);

    const [{ id }] = await sql<{ id: string }>('select public.refund_by_staff($1, 10000, $2, $3) as id', [booking.id, 'Goodwill for the late pickup', admin]) as [{ id: string }];
    const [refund] = await sql<{ amount_paise: number; reason: string; status: string; initiated_by: string }>(
      'select amount_paise, reason, status, initiated_by from public.refunds where id = $1',
      [id],
    );
    expect(refund).toEqual({ amount_paise: 10000, reason: 'admin_decision', status: 'pending', initiated_by: admin });
    expect(await sql('select id from public.ledger_entries where driver_id = $1', [t.driver])).toEqual(ledgerBefore);

    const left = booking.total - 10000;
    expect(await refusal(sql('select public.refund_by_staff($1, $2, $3, $4)', [booking.id, left + 1, 'Too much on purpose', admin]))).toMatchObject({
      code: RT,
      message: expect.stringMatching(/^At most ₹[\d.]+ can be refunded on this payment\.$/),
    });
    await sql('select public.refund_by_staff($1, $2, $3, $4)', [booking.id, left, 'The rest of it', admin]);
  });

  it('refuses anyone who is not staff, and a refund without a reason', async () => {
    const t = await setup();
    const passenger = await createUser();
    const booking = await paidBooking(passenger, t, ['2A']);
    expect(await refusal(sql('select public.refund_by_staff($1, 100, $2, $3)', [booking.id, 'I want money back', passenger]))).toEqual({
      code: RT,
      message: 'Only Routo staff can do this.',
    });
    expect(await refusal(sql('select public.refund_by_staff($1, 100, $2, $3)', [booking.id, 'no', await createAdmin()]))).toMatchObject({ code: RT });
    expect((await pgError(asUser(await createAdmin(), 'select public.refund_by_staff($1, 100, $2, $3)', [booking.id, 'From a client', passenger]))).code).toBe(
      ERR.insufficientPrivilege,
    );
  });
});

describe('settings history (D88)', () => {
  it('shows who changed what, newest first', async () => {
    const admin = await createAdmin();
    const [{ hours }] = await sql<{ hours: number }>('select complaint_response_hours as hours from public.platform_settings') as [{ hours: number }];
    await asUser(admin, 'update public.platform_settings set complaint_response_hours = $1', [hours === 48 ? 47 : 48]);
    await sql('update public.platform_settings set complaint_response_hours = $1', [hours]);
    const history = await asUser<{ changed_by: string; old_values: Record<string, unknown>; new_values: Record<string, unknown> }>(
      admin,
      'select * from public.settings_history_list(5)',
    );
    const target = hours === 48 ? 47 : 48;
    const mine = history.find((h) => h.changed_by === 'Test Admin' && h.new_values.complaint_response_hours === target);
    expect(mine!.old_values.complaint_response_hours).toBe(hours);
    // The change back, by server code, is nobody's.
    const back = history.find((h) => h.old_values.complaint_response_hours === target && h.new_values.complaint_response_hours === hours);
    expect(back!.changed_by).toBe('System');
    expect(await asUser(await createUser(), 'select * from public.settings_history_list(5)')).toEqual([]);
  });
});
