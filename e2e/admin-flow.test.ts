/**
 * Phase 7 end to end on the local stack, with the dashboard's own code
 * (apps/admin/lib) signed in as a staff account:
 *
 *   * an SOS from Routo is texted to the on-call number: the database queues
 *     the text, pg_net calls the send-sms Edge Function, and the function
 *     reports back (with no SMS provider set up, "not sent", with the reason);
 *   * a refund staff decide on goes through the payments function (Razorpay
 *     faked, as in payments-flow); one Razorpay does not take is recorded as
 *     sent by hand;
 *   * a complaint written down by staff is taken and closed;
 *   * the lookups and the overview read what support needs.
 *
 * The ledger and audit log keep the accounts a run creates (D29, D62), so
 * each run makes fresh passengers and drivers and reuses one staff account.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addComplaintNote, closeComplaint, fetchComplaint, logComplaint, takeComplaint } from '../apps/admin/lib/complaints.ts';
import type { AdminClient } from '../apps/admin/lib/kyc-review.ts';
import { fetchBooking, fetchTrip, fetchTripsOnDay, markRefundSent, searchBookings } from '../apps/admin/lib/lookup.ts';
import { fetchHubs, fetchRoutes } from '../apps/admin/lib/network.ts';
import { fetchOverview } from '../apps/admin/lib/overview.ts';
import { fetchAlertContacts, fetchSettings, fetchSettingsHistory } from '../apps/admin/lib/settings.ts';
import { fetchSosTexts } from '../apps/admin/lib/sos.ts';
import type { RoutoClient } from '../packages/mobile/src/auth.ts';
import { fetchTripView, holdSeats } from '../packages/mobile/src/passenger.ts';
import { raiseSos } from '../packages/mobile/src/trips.ts';
import type { Database } from '../packages/shared/src/database.types.ts';
import { addDays, indiaDate, indiaToday } from '../packages/shared/src/india-time.ts';
import { type Db, type Deps, NOT_SET_UP, handlePayments } from '../supabase/functions/_shared/payments.ts';
import type { RazorpayApi, RazorpayRefund } from '../supabase/functions/_shared/razorpay.ts';
import { NO_PROVIDER_FOR_ALERTS } from '../supabase/functions/_shared/sms.ts';
import { run as runStaffScript } from '../scripts/lib/staff-user.mjs';
import { authUsers, localStack } from './support/local-stack.ts';
import { must, ok, seedTrip } from './support/trip-seed.ts';

const ADMIN_EMAIL = 'admin-flow-admin@routo.test';
const stack = localStack();
const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const service: SupabaseClient<Database> = createClient<Database>(stack.url, stack.serviceRoleKey, noSession);
const admin: AdminClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const passenger: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);

let adminId = '';
let passengerId = '';
let passengerPhone = '';
let tripId = '';
let departureDay = '';
let bookingId = '';
let bookingCode = '';

async function signInAdmin() {
  const password = `e2e-${crypto.randomUUID()}`;
  const existing = (await authUsers(stack)).find((u) => u.email === ADMIN_EMAIL);
  if (existing) {
    const { error } = await service.auth.admin.updateUserById(existing.id, { password });
    if (error) throw error;
  } else {
    const dir = await mkdtemp(join(tmpdir(), 'routo-e2e-'));
    try {
      const envPath = join(dir, '.env');
      await writeFile(envPath, `SUPABASE_URL=${stack.url}\nSUPABASE_SERVICE_ROLE_KEY=${stack.serviceRoleKey}\n`);
      await runStaffScript(['--email', ADMIN_EMAIL, '--role', 'admin'], envPath, {
        prompt: { visible: async () => 'no', hidden: async () => password },
        fetch: globalThis.fetch,
        log: () => {},
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const { data, error } = await admin.auth.signInWithPassword({ email: ADMIN_EMAIL, password });
  if (error) throw error;
  adminId = data.user.id;
}

beforeAll(async () => {
  await signInAdmin();
  const day = addDays(indiaToday(), 5);
  ({ tripId } = await seedTrip(service, day));
  const trip = await must(service.from('trips').select('departure_at').eq('id', tripId).single());
  departureDay = indiaDate(new Date(trip.departure_at));

  passengerPhone = `9196${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
  const { data, error } = await service.auth.admin.createUser({ phone: passengerPhone, phone_confirm: true });
  if (error) throw error;
  passengerId = data.user.id;
  await ok(service.from('profiles').update({ full_name: 'Kavita Pant', gender: 'female' }).eq('id', passengerId));
  const password = `e2e-${crypto.randomUUID()}`;
  await ok(service.auth.admin.updateUserById(passengerId, { password }));
  const signedIn = await passenger.auth.signInWithPassword({ phone: passengerPhone, password });
  if (signedIn.error) throw signedIn.error;

  const view = (await fetchTripView(passenger, tripId))!;
  bookingId = await holdSeats(passenger, {
    tripId,
    pickupStopId: view.stops.find((s) => s.hubName === 'Haldwani Bus Stand')!.id,
    dropStopId: view.stops.find((s) => s.hubName === 'Anand Vihar ISBT')!.id,
    passengers: [{ seat_id: view.seats.find((s) => s.seat_code === '2A')!.seat_id, name: 'Kavita Pant', gender: 'female', women_only_adjacent: false }],
  });
  const order = `order_admin_e2e_${Date.now()}`;
  await ok(service.rpc('payment_record_order', { p_booking_id: bookingId, p_order_id: order, p_amount_paise: 65_000 }));
  await ok(service.rpc('payment_confirm', { p_order_id: order, p_payment_id: `pay_${order}`, p_amount_paise: 65_000 }));
  bookingCode = (await must(service.from('bookings').select('code').eq('id', bookingId).single())).code;
});

describe('SOS texts to on-call staff (D82)', () => {
  const before: { oncall_name: string | null; oncall_phone: string | null; backup_name: string | null; backup_phone: string | null } = {
    oncall_name: null,
    oncall_phone: null,
    backup_name: null,
    backup_phone: null,
  };

  beforeAll(async () => {
    Object.assign(before, await must(service.from('alert_contacts').select('oncall_name, oncall_phone, backup_name, backup_phone').single()));
    // Test numbers, not anyone's phone. The stack has no SMS provider, so nothing is sent.
    await ok(service.from('alert_contacts').update({ oncall_name: 'E2E on call', oncall_phone: '919999900009', backup_name: null, backup_phone: null }).eq('id', true));
  });

  afterAll(async () => {
    await ok(service.from('alert_contacts').update(before).eq('id', true));
  });

  it('queues a text, has the send-sms function deliver it, and shows why it was not sent', async () => {
    const id = await raiseSos(passenger, { bookingId, lat: 29.2183, lng: 79.513, message: 'Test alert from the end-to-end tests' });
    try {
      // The database calls send-sms through pg_net after the SOS commits.
      let texts = await fetchSosTexts(admin, [id]);
      for (let i = 0; i < 40 && ['queued', 'sending'].includes(texts.get(id)?.[0]?.status ?? 'queued'); i += 1) {
        await new Promise((r) => setTimeout(r, 500));
        texts = await fetchSosTexts(admin, [id]);
      }
      const [text] = texts.get(id) ?? [];
      expect(text, 'send-sms never reported back: restart the stack (pnpm db:stop, pnpm db:start) so it serves the function').toMatchObject({
        purpose: 'sos_oncall',
        toName: 'E2E on call',
      });
      // With an SMS provider set up this becomes 'sent'; this stack has none.
      expect(text).toMatchObject({ status: 'not_sent', error: NO_PROVIDER_FOR_ALERTS });

      const body = await must(service.from('sms_messages').select('body').eq('sos_alert_id', id).single());
      expect(body.body).toContain('Kavita Pant');
      expect(body.body).toContain('Haldwani to Delhi');
    } finally {
      await ok(service.from('sos_alerts').update({ status: 'resolved', resolved_at: new Date().toISOString(), resolution_note: 'End-to-end test' }).eq('id', id));
    }
  });
});

describe('refunds staff decide on (D87)', () => {
  class FakeRazorpay implements RazorpayApi {
    refunds: { paymentId: string; amount: number }[] = [];
    async createOrder(): Promise<never> {
      throw new Error('not used');
    }
    async fetchPayment(): Promise<never> {
      throw new Error('not used');
    }
    async capturePayment(): Promise<never> {
      throw new Error('not used');
    }
    async refund(paymentId: string, amount: number): Promise<RazorpayRefund> {
      this.refunds.push({ paymentId, amount });
      return { id: `rfnd_fake_${Date.now()}_${this.refunds.length}`, status: 'processed' };
    }
  }
  const razorpay = new FakeRazorpay();
  const config = { keyId: 'rzp_test_Routo', keySecret: 'test_key_secret', webhookSecret: 'test_webhook_secret', baseUrl: 'https://fake.invalid' };

  async function call(who: string, body: Record<string, unknown>, withRazorpay = true) {
    const deps: Deps = { db: service as unknown as Db, userId: async () => who, razorpay: withRazorpay ? { config, api: razorpay } : null };
    const response = await handlePayments(new Request('http://localhost/functions/v1/payments', { method: 'POST', body: JSON.stringify(body) }), deps);
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  it('sends a staff refund to Razorpay, and refuses anyone who is not staff', async () => {
    const refused = await call(passengerId, { action: 'staff-refund', bookingId, amountPaise: 10_000, note: 'Please refund me' });
    expect(refused).toEqual({ status: 400, body: { error: 'Only staff can do this.' } });

    const done = await call(adminId, { action: 'staff-refund', bookingId, amountPaise: 10_000, note: 'Goodwill: pickup was 40 minutes late' });
    expect(done).toMatchObject({ status: 200, body: { refundStatus: 'processed' } });
    expect(razorpay.refunds.at(-1)).toEqual({ paymentId: expect.stringMatching(/^pay_order_admin_e2e_/), amount: 10_000 });

    const view = (await fetchBooking(admin, bookingId))!;
    expect(view.refundable_paise).toBe(55_000);
    expect(view.refunds.at(-1)).toMatchObject({ reason: 'admin_decision', status: 'processed', by: ADMIN_EMAIL });

    const tooMuch = await call(adminId, { action: 'staff-refund', bookingId, amountPaise: 55_001, note: 'More than is left' });
    expect(tooMuch).toEqual({ status: 400, body: { error: 'At most ₹550 can be refunded on this payment.' } });

    // Driver at fault (D100): the same refund, taken from the driver's earnings and marked on the booking.
    const fault = await call(adminId, { action: 'staff-refund', bookingId, amountPaise: 1_000, note: 'Driver at fault: rude to the passenger', driverAtFault: true });
    expect(fault).toMatchObject({ status: 200, body: { refundStatus: 'processed' } });
    const refunds = (await fetchBooking(admin, bookingId))!.refunds;
    expect(refunds.map((r) => r.driver_at_fault)).toEqual([false, true]);
  });

  it('lists one Razorpay did not take, until staff record it as sent by hand', async () => {
    const result = await call(adminId, { action: 'staff-refund', bookingId, amountPaise: 5_000, note: 'Second goodwill refund' }, false);
    expect(result).toMatchObject({ status: 200, body: { refundStatus: 'failed' } });
    const [failed] = (await fetchBooking(admin, bookingId))!.refunds.filter((r) => r.status === 'failed');
    expect(failed!.note).toBe(`Second goodwill refund · ${NOT_SET_UP}`);
    const { data: listed } = await admin.rpc('refunds_needing_attention');
    expect((listed ?? []).map((r) => r.refund_id)).toContain(failed!.id);

    await markRefundSent(admin, failed!.id, 'UTR 412345678901');
    const after = (await fetchBooking(admin, bookingId))!.refunds.find((r) => r.id === failed!.id)!;
    expect(after).toMatchObject({ status: 'processed' });
    expect(after.note).toContain(NOT_SET_UP);
    expect(after.note).toContain('Sent by hand, reference UTR 412345678901.');
  });
});

describe('a complaint, written down by staff and closed (D84)', () => {
  it('is the passenger\'s, about their booking, with every step recorded', async () => {
    const id = await logComplaint(admin, {
      phone: `+${passengerPhone.slice(0, 2)} ${passengerPhone.slice(2)}`,
      bookingCode,
      category: 'delay_or_no_show',
      description: 'Called in: the car came 40 minutes late to Haldwani Bus Stand.',
    });
    await takeComplaint(admin, id, adminId);
    await addComplaintNote(admin, id, adminId, 'Spoke to the driver; traffic at Rudrapur.');
    await closeComplaint(admin, id, adminId, 'resolved', 'Refunded ₹100 for the delay and told the passenger.');

    const c = (await fetchComplaint(admin, id))!;
    expect(c).toMatchObject({ status: 'resolved', raised_by: passengerId, booking_id: bookingId, trip_id: tripId, assigned_to: adminId });
    expect(c.events.map((e) => e.to_status ?? 'note')).toEqual(['open', 'note', 'in_review', 'note', 'resolved']);
    expect(c.events[1]!.note).toBe('Written down by staff from a call or message.');
  });
});

describe('what support looks up', () => {
  it('finds the booking by code and by phone, and shows its trip', async () => {
    expect((await searchBookings(admin, bookingCode)).map((b) => b.id)).toEqual([bookingId]);
    expect((await searchBookings(admin, passengerPhone.slice(2))).map((b) => b.id)).toContain(bookingId);

    const day = await fetchTripsOnDay(admin, departureDay);
    expect(day.find((t) => t.id === tripId)).toMatchObject({ seatsBooked: 1, driverName: 'Mohan Bisht' });
    const trip = (await fetchTrip(admin, tripId))!;
    expect(trip.bookings.map((b) => b.code)).toContain(bookingCode);
  });

  it('reads the overview, the network and the settings', async () => {
    const overview = await fetchOverview(admin);
    expect(overview.sos_open).toBeGreaterThanOrEqual(0);
    const routes = await fetchRoutes(admin);
    expect(routes.find((r) => r.origin === 'Haldwani' && r.destination === 'Delhi')!.stops.filter((s) => s.kind === 'pickup').map((s) => s.name)).toEqual([
      'Kathgodam Railway Station',
      'Haldwani Bus Stand',
      'Rudrapur Bus Stand',
    ]);
    expect((await fetchHubs(admin)).length).toBeGreaterThanOrEqual(5);
    expect((await fetchSettings(admin)).commissionBps).toBeLessThanOrEqual(2000);
    await fetchSettingsHistory(admin);
    await fetchAlertContacts(admin);
  });

  it('shows staff data to staff only', async () => {
    await expect(fetchOverview(passenger as unknown as AdminClient)).rejects.toMatchObject({ code: 'RT001' });
    expect(await searchBookings(passenger as unknown as AdminClient, bookingCode)).toEqual([]);
    const { data } = await passenger.from('alert_contacts').select('oncall_phone');
    expect(data).toEqual([]);
  });
});
