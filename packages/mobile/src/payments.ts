/**
 * Paying and cancelling, for Routo and Routo Partner. Each call goes to the
 * `payments` Edge Function as the signed-in user (D71); the function talks to
 * Razorpay and the database decides. Plain functions over a supabase-js
 * client, so the end-to-end tests run this exact code.
 */
import { BRAND } from '@routo/shared';
import type { RoutoClient } from './auth.ts';

/** What Razorpay Checkout needs to open for a held booking. */
export interface CheckoutOrder {
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: 'INR';
  bookingCode: string;
  prefill: { name: string; contact: string };
  holdExpiresAt: string;
}

/** What Checkout hands back when the passenger has paid. */
export interface CheckoutSuccess {
  orderId: string;
  paymentId: string;
  signature: string;
}

export type PaymentOutcome = 'confirmed' | 'already_confirmed' | 'already_refunded' | 'seats_lost' | 'duplicate_refunded';

/**
 * A refusal from the payments function, written for people. It carries code
 * RT001 so friendlyError() shows the message as it is.
 */
export class PaymentsError extends Error {
  readonly code = 'RT001';
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'PaymentsError';
  }
}

async function callPayments<T>(client: RoutoClient, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.functions.invoke('payments', { body });
  if (error) {
    // An answer from the function: use its message. Anything else (no network) is passed on.
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      const json = (await response.json().catch(() => ({}))) as { error?: unknown };
      if (typeof json.error === 'string') throw new PaymentsError(json.error, response.status);
    }
    throw error;
  }
  return data as T;
}

/** Creates (or reuses) the Razorpay order for a held booking. Starting to pay extends the hold once. */
export function startCheckout(client: RoutoClient, bookingId: string): Promise<CheckoutOrder> {
  return callPayments(client, { action: 'checkout', bookingId });
}

/** Reports Checkout's success; the server checks the signature with Razorpay before confirming. */
export function confirmPayment(
  client: RoutoClient,
  success: CheckoutSuccess,
): Promise<{ outcome: PaymentOutcome; bookingId: string; refundPaise: number | null; refundStatus: string | null }> {
  return callPayments(client, { action: 'verify', ...success });
}

export interface CancellationQuoteSeat {
  seat_code: string;
  price_paise: number;
  tier: 'free' | 'fee' | 'no_refund';
  fee_paise: number;
  refund_paise: number;
}

/** What cancelling now would give back, seat by seat (rule 8). Read only. */
export async function fetchCancellationQuote(client: RoutoClient, bookingId: string): Promise<CancellationQuoteSeat[]> {
  const { data, error } = await client.rpc('cancellation_quote', { p_booking_id: bookingId });
  if (error) throw error;
  return data as CancellationQuoteSeat[];
}

export function cancelBooking(client: RoutoClient, bookingId: string): Promise<{ refundPaise: number; refundStatus: string | null }> {
  return callPayments(client, { action: 'cancel-booking', bookingId });
}

export function cancelTrip(
  client: RoutoClient,
  tripId: string,
  reason: string,
): Promise<{ bookingsCancelled: number; refundsSent: number; refundsFailed: number }> {
  return callPayments(client, { action: 'cancel-trip', tripId, reason });
}

/** What the checkout page posts back to the app. */
export type CheckoutMessage =
  | { type: 'success'; razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
  | { type: 'failed'; description: string }
  | { type: 'dismissed' };

/**
 * A page that opens Razorpay Checkout for an order, shown in a WebView: the
 * native Razorpay SDK needs a development build, and Expo Go has none (D71).
 * The order is embedded as JSON with "<" escaped, so nothing in it can end the
 * script early.
 */
export function checkoutPage(order: CheckoutOrder, description: string): string {
  const options = {
    key: order.keyId,
    order_id: order.orderId,
    amount: order.amountPaise,
    currency: order.currency,
    name: BRAND.name,
    description,
    prefill: order.prefill,
    theme: { color: '#0B4D3F' },
    retry: { enabled: true, max_count: 3 },
  };
  const json = JSON.stringify(options).replace(/</g, '\\u003c');
  return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="background:#F2F4F3">
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
  function post(message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
  var options = ${json};
  options.handler = function (r) {
    post({ type: 'success', razorpay_order_id: r.razorpay_order_id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature });
  };
  options.modal = { ondismiss: function () { post({ type: 'dismissed' }); }, confirm_close: true };
  if (typeof Razorpay === 'undefined') {
    post({ type: 'failed', description: 'Could not reach Razorpay. Check your internet connection and try again.' });
  } else {
    var checkout = new Razorpay(options);
    checkout.on('payment.failed', function (r) {
      post({ type: 'failed', description: (r && r.error && r.error.description) || 'The payment did not go through.' });
    });
    checkout.open();
  }
</script>
</body></html>`;
}

/** Reads a message from the checkout page, or null if it is not one. */
export function parseCheckoutMessage(data: string): CheckoutMessage | null {
  try {
    const m = JSON.parse(data) as Partial<Record<string, unknown>>;
    if (m.type === 'success' && typeof m.razorpay_order_id === 'string' && typeof m.razorpay_payment_id === 'string' && typeof m.razorpay_signature === 'string') {
      return { type: 'success', razorpay_order_id: m.razorpay_order_id, razorpay_payment_id: m.razorpay_payment_id, razorpay_signature: m.razorpay_signature };
    }
    if (m.type === 'failed') return { type: 'failed', description: typeof m.description === 'string' ? m.description : 'The payment did not go through.' };
    if (m.type === 'dismissed') return { type: 'dismissed' };
    return null;
  } catch {
    return null;
  }
}

/** Links Checkout opens for UPI apps (upi://, intent://, tez:// and the like) belong to the phone, not the WebView. */
export function isAppLink(url: string): boolean {
  return !/^(https?|about|data|blob):/i.test(url);
}
