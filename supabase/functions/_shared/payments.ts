/**
 * The payments Edge Functions' request handling (D71 to D73), free of Deno so
 * Node tests run it against the local stack. The database decides everything
 * about money (supabase/migrations/20261204000100_payments_and_cancellations.sql);
 * this file talks to Razorpay and passes results between the two.
 */
import {
  type RazorpayApi,
  type RazorpayConfig,
  type RazorpayPayment,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from './razorpay.ts';

/** The part of a supabase-js client these handlers use: database functions, as the service role. */
export interface Db {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

export interface Deps {
  db: Db;
  /** The signed-in user making the request, or null. */
  userId(req: Request): Promise<string | null>;
  /** Null when Razorpay keys are not set: payments answer "not set up". */
  razorpay: { config: RazorpayConfig; api: RazorpayApi } | null;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const NOT_SET_UP = 'Payments are not set up on this server yet.';

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/** A message for people: the database's RT001 text, or a plain sentence. */
class Refusal extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

async function call<T>(db: Db, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) {
    if (error.code === 'RT001') throw new Refusal(error.message);
    throw new Error(`${fn}: ${error.message}`);
  }
  return data as T;
}

/** Sends one refund the database recorded to Razorpay, and records the answer. */
async function sendRefund(deps: Deps, refundId: string): Promise<'processed' | 'pending' | 'failed'> {
  const [target] = await call<{ provider_payment_id: string; amount_paise: number; status: string }[]>(deps.db, 'refund_target', {
    p_refund_id: refundId,
  });
  if (target === undefined || target.status !== 'pending') return 'failed';
  if (deps.razorpay === null) {
    await call(deps.db, 'refund_record', { p_refund_id: refundId, p_provider_refund_id: null, p_status: 'failed', p_note: NOT_SET_UP });
    return 'failed';
  }
  try {
    const refund = await deps.razorpay.api.refund(target.provider_payment_id, target.amount_paise, { routo_refund_id: refundId });
    const status = refund.status === 'processed' ? 'processed' : refund.status === 'failed' ? 'failed' : 'pending';
    await call(deps.db, 'refund_record', { p_refund_id: refundId, p_provider_refund_id: refund.id, p_status: status });
    return status;
  } catch (error) {
    // Left for staff to send by hand; the passenger is told it is on its way.
    await call(deps.db, 'refund_record', {
      p_refund_id: refundId,
      p_provider_refund_id: null,
      p_status: 'failed',
      p_note: `Could not be sent automatically: ${(error as Error).message}`,
    });
    return 'failed';
  }
}

interface Confirmed {
  outcome: 'confirmed' | 'already_confirmed' | 'already_refunded' | 'seats_lost' | 'duplicate_refunded';
  booking_id: string;
  refund_id: string | null;
  refund_paise: number | null;
}

/** Records a captured payment, and refunds it at once if the seats could not be kept. */
async function settle(deps: Deps, payment: RazorpayPayment, raw: unknown) {
  const [result] = await call<Confirmed[]>(deps.db, 'payment_confirm', {
    p_order_id: payment.order_id,
    p_payment_id: payment.id,
    p_amount_paise: payment.amount,
    p_method: payment.method ?? null,
    p_raw: raw,
  });
  const refundStatus = result!.refund_id === null ? null : await sendRefund(deps, result!.refund_id);
  return { outcome: result!.outcome, bookingId: result!.booking_id, refundPaise: result!.refund_paise, refundStatus };
}

// ---------------------------------------------------------------------------
// POST /functions/v1/payments  { action, ... }
// ---------------------------------------------------------------------------

async function checkout(deps: Deps, userId: string, body: Record<string, unknown>) {
  if (deps.razorpay === null) throw new Refusal(NOT_SET_UP, 503);
  const bookingId = String(body.bookingId ?? '');
  if (!UUID.test(bookingId)) throw new Refusal('Choose a booking to pay for.');

  const [ready] = await call<
    { amount_paise: number; booking_code: string; contact_phone: string | null; passenger_name: string | null; open_order_id: string | null; hold_expires_at: string }[]
  >(deps.db, 'payment_prepare', { p_booking_id: bookingId, p_user_id: userId });
  let orderId = ready!.open_order_id;
  let holdExpiresAt = ready!.hold_expires_at;
  if (orderId === null) {
    const order = await deps.razorpay.api.createOrder({ amountPaise: ready!.amount_paise, receipt: ready!.booking_code, notes: { booking_id: bookingId } });
    orderId = order.id;
    holdExpiresAt = await call<string>(deps.db, 'payment_record_order', {
      p_booking_id: bookingId,
      p_order_id: order.id,
      p_amount_paise: ready!.amount_paise,
    });
  }
  return {
    keyId: deps.razorpay.config.keyId,
    orderId,
    amountPaise: ready!.amount_paise,
    currency: 'INR',
    bookingCode: ready!.booking_code,
    prefill: { name: ready!.passenger_name ?? '', contact: ready!.contact_phone ?? '' },
    holdExpiresAt,
  };
}

async function verify(deps: Deps, body: Record<string, unknown>) {
  if (deps.razorpay === null) throw new Refusal(NOT_SET_UP, 503);
  const orderId = String(body.orderId ?? '');
  const paymentId = String(body.paymentId ?? '');
  const signature = String(body.signature ?? '');
  if (!(await verifyPaymentSignature(orderId, paymentId, signature, deps.razorpay.config.keySecret))) {
    throw new Refusal('This payment could not be checked. If money left your account, it will be refunded.');
  }
  // The signature proves Razorpay issued this payment for this order; ask Razorpay for its state.
  let payment = await deps.razorpay.api.fetchPayment(paymentId);
  if (payment.order_id !== orderId) throw new Refusal('This payment could not be checked. If money left your account, it will be refunded.');
  if (payment.status === 'authorized') payment = await deps.razorpay.api.capturePayment(paymentId, payment.amount);
  if (payment.status !== 'captured') {
    await call(deps.db, 'payment_failed', { p_order_id: orderId, p_payment_id: paymentId, p_raw: payment });
    throw new Refusal('The payment did not go through. Your seats are still held: try again.', 402);
  }
  return settle(deps, payment, payment);
}

async function cancelBooking(deps: Deps, userId: string, body: Record<string, unknown>) {
  const bookingId = String(body.bookingId ?? '');
  if (!UUID.test(bookingId)) throw new Refusal('Choose a booking to cancel.');
  const rows = await call<{ refund_id: string | null; refund_paise: number }[]>(deps.db, 'booking_cancel', {
    p_booking_id: bookingId,
    p_user_id: userId,
  });
  const row = rows[0]!;
  const refundStatus = row.refund_id === null ? null : await sendRefund(deps, row.refund_id);
  return { refundPaise: row.refund_paise, refundStatus };
}

async function cancelTrip(deps: Deps, userId: string, body: Record<string, unknown>) {
  const tripId = String(body.tripId ?? '');
  if (!UUID.test(tripId)) throw new Refusal('Choose a trip to cancel.');
  const rows = await call<{ booking_id: string; refund_id: string | null; refund_paise: number }[]>(deps.db, 'trip_cancel', {
    p_trip_id: tripId,
    p_user_id: userId,
    p_reason: String(body.reason ?? ''),
  });
  let refundsSent = 0;
  let refundsFailed = 0;
  for (const row of rows) {
    if (row.refund_id === null) continue;
    if ((await sendRefund(deps, row.refund_id)) === 'failed') refundsFailed += 1;
    else refundsSent += 1;
  }
  return { bookingsCancelled: rows.length, refundsSent, refundsFailed };
}

/**
 * A refund staff decide on, from the admin dashboard (D87): the database
 * checks the caller is an admin and caps the amount at what is left to
 * refund, then it goes to Razorpay like any other refund. With
 * `driverAtFault` the database also takes it from the driver's earnings.
 */
async function staffRefund(deps: Deps, userId: string, body: Record<string, unknown>) {
  const bookingId = String(body.bookingId ?? '');
  if (!UUID.test(bookingId)) throw new Refusal('Choose a booking to refund.');
  const amountPaise = Number(body.amountPaise);
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Refusal('Give an amount above zero.');
  const refundId = await call<string>(deps.db, 'refund_by_staff', {
    p_booking_id: bookingId,
    p_amount_paise: amountPaise,
    p_note: String(body.note ?? ''),
    p_user_id: userId,
    // Staff found the driver at fault: the refund comes out of their earnings (D100).
    p_driver_at_fault: body.driverAtFault === true,
  });
  return { refundId, refundStatus: await sendRefund(deps, refundId) };
}

export async function handlePayments(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  const userId = await deps.userId(req);
  if (userId === null) return reply(401, { error: 'Sign in again.' });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'The request was not understood.' });
  }

  try {
    switch (body.action) {
      case 'checkout':
        return reply(200, await checkout(deps, userId, body));
      case 'verify':
        return reply(200, await verify(deps, body));
      case 'cancel-booking':
        return reply(200, await cancelBooking(deps, userId, body));
      case 'cancel-trip':
        return reply(200, await cancelTrip(deps, userId, body));
      case 'staff-refund':
        return reply(200, await staffRefund(deps, userId, body));
      default:
        return reply(400, { error: 'The request was not understood.' });
    }
  } catch (error) {
    if (error instanceof Refusal) return reply(error.status, { error: error.message });
    console.error(error);
    return reply(500, { error: 'Something went wrong. Please try again.' });
  }
}

// ---------------------------------------------------------------------------
// POST /functions/v1/razorpay-webhook  (no user; signed by Razorpay)
// ---------------------------------------------------------------------------

interface WebhookEvent {
  event: string;
  payload: {
    payment?: { entity: RazorpayPayment };
    refund?: { entity: { id: string; status: string } };
  };
}

/**
 * Razorpay's word on payments and refunds, for when the app could not report
 * a payment (the phone went offline after paying). Each delivery is recorded
 * once by its event id, so a retry changes nothing.
 */
export async function handleWebhook(req: Request, deps: Pick<Deps, 'db' | 'razorpay'>): Promise<Response> {
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  const secret = deps.razorpay?.config.webhookSecret ?? null;
  if (secret === null) return reply(503, { error: NOT_SET_UP });

  const raw = await req.text();
  const signature = req.headers.get('x-razorpay-signature') ?? '';
  if (!(await verifyWebhookSignature(raw, signature, secret))) return reply(401, { error: 'Bad signature.' });

  let event: WebhookEvent;
  try {
    event = JSON.parse(raw) as WebhookEvent;
  } catch {
    return reply(400, { error: 'Not JSON.' });
  }
  const eventId = req.headers.get('x-razorpay-event-id') ?? '';
  if (eventId === '') return reply(400, { error: 'No event id.' });

  const full: Deps = { db: deps.db, razorpay: deps.razorpay, userId: async () => null };
  try {
    const fresh = await call<boolean>(deps.db, 'payment_event_record', { p_event_id: eventId, p_event_type: event.event, p_payload: event });
    if (!fresh) return reply(200, { duplicate: true });

    const payment = event.payload.payment?.entity;
    if ((event.event === 'payment.captured' || event.event === 'order.paid') && payment !== undefined) {
      return reply(200, await settle(full, payment, event));
    }
    if (event.event === 'payment.failed' && payment !== undefined) {
      await call(deps.db, 'payment_failed', { p_order_id: payment.order_id, p_payment_id: payment.id, p_raw: event });
      return reply(200, { recorded: true });
    }
    const refund = event.payload.refund?.entity;
    if ((event.event === 'refund.processed' || event.event === 'refund.failed') && refund !== undefined) {
      const refundId = await call<string | null>(deps.db, 'refund_by_provider_id', { p_provider_refund_id: refund.id });
      if (refundId !== null) {
        await call(deps.db, 'refund_record', {
          p_refund_id: refundId,
          p_provider_refund_id: refund.id,
          p_status: event.event === 'refund.processed' ? 'processed' : 'failed',
        });
      }
      return reply(200, { recorded: refundId !== null });
    }
    return reply(200, { ignored: event.event });
  } catch (error) {
    // An order Routo did not create (no payment waiting for it): nothing to do.
    if (error instanceof Error && /No payment is waiting for order/.test(error.message)) return reply(200, { ignored: 'unknown order' });
    console.error(error);
    return reply(500, { error: 'Could not record this event.' });
  }
}
