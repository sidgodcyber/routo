/**
 * Phase 5 end to end on the local stack: a passenger holds seats in Routo,
 * pays, cancels; a driver cancels a trip; Razorpay's webhook arrives twice.
 *
 * The payments Edge Function's own request handling (supabase/functions/
 * _shared/payments.ts) runs here against the real database, with a stand-in
 * for Razorpay's API, because the local stack has no Razorpay keys and no way
 * to receive Razorpay's webhooks. One test calls the deployed function itself,
 * to show it runs and knows the signed-in user.
 */
import { createHmac } from 'node:crypto';
import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type RoutoClient, friendlyError } from '../packages/mobile/src/auth.ts';
import { cancelBooking, startCheckout } from '../packages/mobile/src/payments.ts';
import { type TripView, fetchBooking, fetchTripView, holdSeats } from '../packages/mobile/src/passenger.ts';
import { toStoredPhone } from '../packages/shared/src/auth.ts';
import type { Database } from '../packages/shared/src/database.types.ts';
import { parsePassengers, passengerInputs } from '../packages/shared/src/hold.ts';
import { addDays, indiaToday } from '../packages/shared/src/india-time.ts';
import { type Db, type Deps, NOT_SET_UP, handlePayments, handleWebhook } from '../supabase/functions/_shared/payments.ts';
import type { RazorpayApi, RazorpayPayment, RazorpayRefund } from '../supabase/functions/_shared/razorpay.ts';
import { authUsers, localStack } from './support/local-stack.ts';
import { clearBookings, must, ok, removeSeededDriver, seedTrip, signIn } from './support/trip-seed.ts';

const stack = localStack();
// passenger-flow also uses 00007 and 00008; each file clears their bookings first.
const NEHA = '9999900007';
const RAVI = '9999900008';
const KEY_SECRET = 'test_key_secret';
const WEBHOOK_SECRET = 'test_webhook_secret';

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const service: SupabaseClient<Database> = createClient<Database>(stack.url, stack.serviceRoleKey, noSession);
const neha: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const ravi: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);

const DAY = addDays(indiaToday(), 5);
let driverId = '';
let tripId = '';
let registration = '';
let nehaId = '';
let raviId = '';

/** Razorpay, in memory: orders, payments made against them, and refunds. */
class FakeRazorpay implements RazorpayApi {
  orders = new Map<string, number>();
  payments = new Map<string, RazorpayPayment>();
  refunds: { paymentId: string; amount: number }[] = [];
  failRefunds = false;
  private n = 0;

  async createOrder({ amountPaise }: { amountPaise: number }) {
    const id = `order_fake_${Date.now()}_${++this.n}`;
    this.orders.set(id, amountPaise);
    return { id, amount: amountPaise, status: 'created' };
  }
  async fetchPayment(id: string) {
    return this.payments.get(id)!;
  }
  async capturePayment(id: string) {
    const p = { ...this.payments.get(id)!, status: 'captured' as const };
    this.payments.set(id, p);
    return p;
  }
  async refund(paymentId: string, amount: number): Promise<RazorpayRefund> {
    if (this.failRefunds) throw new Error('Razorpay is not answering');
    this.refunds.push({ paymentId, amount });
    return { id: `rfnd_fake_${++this.n}`, status: 'processed' };
  }
  /** What Checkout does when the passenger pays: a payment, and its signature for the app. */
  pay(orderId: string, status: RazorpayPayment['status'] = 'captured') {
    const id = `pay_fake_${Date.now()}_${++this.n}`;
    this.payments.set(id, { id, order_id: orderId, amount: this.orders.get(orderId)!, status, method: 'card' });
    const signature = createHmac('sha256', KEY_SECRET).update(`${orderId}|${id}`).digest('hex');
    return { paymentId: id, signature };
  }
}

const razorpay = new FakeRazorpay();
const config = { keyId: 'rzp_test_Routo', keySecret: KEY_SECRET, webhookSecret: WEBHOOK_SECRET, baseUrl: 'https://fake.invalid' };
const users = new Map<string, string>();
const deps: Deps = {
  db: service as unknown as Db,
  userId: async (req) => users.get(req.headers.get('Authorization') ?? '') ?? null,
  razorpay: { config, api: razorpay },
};

/** Calls the payments handler as `who`, the way the app's request would arrive. */
async function as(who: string, body: Record<string, unknown>, d: Deps = deps) {
  const token = `Bearer test-${who}`;
  users.set(token, who);
  const response = await handlePayments(
    new Request('http://localhost/functions/v1/payments', { method: 'POST', headers: { Authorization: token }, body: JSON.stringify(body) }),
    d,
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function webhook(eventId: string, event: unknown, secret = WEBHOOK_SECRET) {
  const raw = JSON.stringify(event);
  const response = await handleWebhook(
    new Request('http://localhost/functions/v1/razorpay-webhook', {
      method: 'POST',
      headers: { 'x-razorpay-signature': createHmac('sha256', secret).update(raw).digest('hex'), 'x-razorpay-event-id': eventId },
      body: raw,
    }),
    deps,
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function hold(client: RoutoClient, codes: string[], name: string, gender: 'female' | 'male') {
  const view = (await fetchTripView(client, tripId)) as TripView;
  const chosen = codes.map((c) => view.seats.find((s) => s.seat_code === c)!);
  const parsed = parsePassengers(passengerInputs(chosen, { full_name: name, gender }).map((p) => ({ ...p, name, gender })), chosen);
  if (!parsed.ok) throw new Error('form');
  const pickup = view.stops.find((s) => s.hubName === 'Haldwani Bus Stand')!;
  const drop = view.stops.find((s) => s.hubName === 'Anand Vihar ISBT')!;
  return holdSeats(client, { tripId, pickupStopId: pickup.id, dropStopId: drop.id, passengers: parsed.passengers });
}

/** Holds, checks out and pays: a confirmed booking. */
async function paid(client: RoutoClient, who: string, codes: string[]) {
  const id = await hold(client, codes, 'Neha Joshi', 'female');
  const checkout = await as(who, { action: 'checkout', bookingId: id });
  const { paymentId, signature } = razorpay.pay(String(checkout.body.orderId));
  const verified = await as(who, { action: 'verify', orderId: checkout.body.orderId, paymentId, signature });
  expect(verified.body.outcome).toBe('confirmed');
  return id;
}

beforeAll(async () => {
  for (const number of [NEHA, RAVI]) {
    const existing = (await authUsers(stack)).find((u) => u.phone === toStoredPhone(number));
    if (existing) await clearBookings(service, existing.id);
  }
  ({ driverId, tripId, registration } = await seedTrip(service, DAY));
  nehaId = await signIn(neha, NEHA, 'Neha Joshi', 'female');
  raviId = await signIn(ravi, RAVI, 'Ravi Kumar', 'male');
});

afterAll(() => removeSeededDriver(service, stack, driverId, [nehaId, raviId]));

describe('paying for held seats', () => {
  it('creates one Razorpay order for a hold, gives the passenger 10 minutes, and reuses the order on retry', async () => {
    const id = await hold(neha, ['2A', '2B'], 'Neha Joshi', 'female');
    const first = await as(nehaId, { action: 'checkout', bookingId: id });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ keyId: 'rzp_test_Routo', amountPaise: 130_000, currency: 'INR', prefill: { name: 'Neha Joshi' } });
    const minutes = (new Date(String(first.body.holdExpiresAt)).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(9.5);

    const again = await as(nehaId, { action: 'checkout', bookingId: id });
    expect(again.body.orderId).toBe(first.body.orderId);
    expect(razorpay.orders.size).toBe(1);
  });

  it('confirms the booking when Checkout\'s signature checks out, and only then shows the registration number', async () => {
    const [booking] = await must(service.from('bookings').select('id').eq('passenger_id', nehaId).eq('status', 'pending_payment'));
    const orderId = [...razorpay.orders.keys()][0]!;

    const forged = await as(nehaId, { action: 'verify', orderId, paymentId: 'pay_forged', signature: 'f'.repeat(64) });
    expect(forged).toEqual({
      status: 400,
      body: { error: 'This payment could not be checked. If money left your account, it will be refunded.' },
    });

    const { paymentId, signature } = razorpay.pay(orderId);
    const verified = await as(nehaId, { action: 'verify', orderId, paymentId, signature });
    expect(verified).toEqual({ status: 200, body: { outcome: 'confirmed', bookingId: booking!.id, refundPaise: null, refundStatus: null } });

    const summary = await fetchBooking(neha, booking!.id);
    expect(summary?.status).toBe('confirmed');
    const { data: listing } = await neha.rpc('trip_listing', { p_trip_id: tripId });
    expect((listing as { registration_number: string }[])[0]!.registration_number).toBe(registration);
  });

  it('keeps the hold when the payment fails, so the passenger can try again', async () => {
    const id = await hold(ravi, ['3A'], 'Ravi Kumar', 'male');
    const checkout = await as(raviId, { action: 'checkout', bookingId: id });
    const { paymentId, signature } = razorpay.pay(String(checkout.body.orderId), 'failed');
    const result = await as(raviId, { action: 'verify', orderId: checkout.body.orderId, paymentId, signature });
    expect(result).toEqual({ status: 402, body: { error: 'The payment did not go through. Your seats are still held: try again.' } });
    expect((await fetchBooking(ravi, id))?.status).toBe('pending_payment');
  });

  it('refunds at once a payment made after the seats went to someone else', async () => {
    const late = await hold(ravi, ['3C'], 'Ravi Kumar', 'male');
    const checkout = await as(raviId, { action: 'checkout', bookingId: late });
    // The hold runs out while Ravi is paying, and Neha takes the seat.
    await ok(service.from('bookings').update({ hold_expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', late));
    await hold(neha, ['3C'], 'Neha Joshi', 'female');

    const { paymentId, signature } = razorpay.pay(String(checkout.body.orderId));
    const result = await as(raviId, { action: 'verify', orderId: checkout.body.orderId, paymentId, signature });
    expect(result.body).toMatchObject({ outcome: 'seats_lost', refundPaise: 65_000, refundStatus: 'processed' });
    expect(razorpay.refunds.at(-1)).toEqual({ paymentId, amount: 65_000 });
  });

  it('says plainly when payments are not set up', async () => {
    const id = await hold(ravi, ['1A'], 'Ravi Kumar', 'male');
    expect(await as(raviId, { action: 'checkout', bookingId: id }, { ...deps, razorpay: null })).toEqual({ status: 503, body: { error: NOT_SET_UP } });
  });
});

describe('Razorpay\'s webhook', () => {
  it('confirms a payment the app never reported, once however often it arrives', async () => {
    const id = await hold(ravi, ['1A'], 'Ravi Kumar', 'male');
    const checkout = await as(raviId, { action: 'checkout', bookingId: id });
    const { paymentId } = razorpay.pay(String(checkout.body.orderId));
    const event = { event: 'payment.captured', payload: { payment: { entity: razorpay.payments.get(paymentId) } } };
    const eventId = `evt_${paymentId}`;

    expect(await webhook(eventId, event, 'wrong_secret')).toEqual({ status: 401, body: { error: 'Bad signature.' } });
    expect((await webhook(eventId, event)).body).toMatchObject({ outcome: 'confirmed', bookingId: id });
    expect(await webhook(eventId, event)).toEqual({ status: 200, body: { duplicate: true } });
    expect((await fetchBooking(ravi, id))?.status).toBe('confirmed');
  });

  it('ignores orders Routo did not create', async () => {
    const event = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_elsewhere', amount: 100, status: 'captured' } } } };
    expect(await webhook(`evt_other_${Date.now()}`, event)).toEqual({ status: 200, body: { ignored: 'unknown order' } });
  });
});

describe('cancelling', () => {
  it('a passenger cancels well before departure and gets everything back', async () => {
    const id = await paid(neha, nehaId, ['2C']);
    const result = await as(nehaId, { action: 'cancel-booking', bookingId: id });
    expect(result).toEqual({ status: 200, body: { refundPaise: 65_000, refundStatus: 'processed' } });
    expect((await fetchBooking(neha, id))?.status).toBe('cancelled');
    const [refund] = await must(service.from('refunds').select('status, provider_refund_id, reason').eq('booking_id', id));
    expect(refund).toMatchObject({ status: 'processed', reason: 'passenger_cancellation' });
  });

  it('records a refund Razorpay could not take, for staff to send', async () => {
    const id = await paid(neha, nehaId, ['3A']);
    razorpay.failRefunds = true;
    try {
      const result = await as(nehaId, { action: 'cancel-booking', bookingId: id });
      expect(result.body).toEqual({ refundPaise: 65_000, refundStatus: 'failed' });
      const [refund] = await must(service.from('refunds').select('status, note').eq('booking_id', id));
      expect(refund!.status).toBe('failed');
      expect(refund!.note).toMatch(/(^| · )Could not be sent automatically: Razorpay is not answering$/);
    } finally {
      razorpay.failRefunds = false;
    }
  });

  it('the driver cancels the trip: every paid passenger is refunded in full', async () => {
    expect((await as(nehaId, { action: 'cancel-trip', tripId, reason: 'Not my trip at all' })).body).toEqual({ error: 'This trip is not one of yours.' });

    const before = razorpay.refunds.length;
    const result = await as(driverId, { action: 'cancel-trip', tripId, reason: 'The vehicle broke down' });
    expect(result.status).toBe(200);
    // Ravi's webhook-confirmed 1A and the earlier paid seats still standing.
    expect(result.body.refundsFailed).toBe(0);
    expect(razorpay.refunds.length - before).toBe(result.body.refundsSent);
    const { data: trip } = await service.from('trips').select('status').eq('id', tripId).single();
    expect(trip?.status).toBe('cancelled');
  });
});

describe('the deployed payments function', () => {
  it('runs on the local stack and acts for the signed-in passenger', async () => {
    const error = await cancelBooking(neha, '00000000-0000-4000-8000-000000000000').catch((e: unknown) => e);
    expect(friendlyError(error)).toBe('This booking is not one of yours.');
    const notSetUp = await startCheckout(neha, '00000000-0000-4000-8000-000000000000').catch((e: unknown) => e);
    // The local stack has Razorpay keys only if they were added to supabase/functions/.env.
    expect([NOT_SET_UP, 'This booking is not one of yours.']).toContain(friendlyError(notSetUp));
  });
});
