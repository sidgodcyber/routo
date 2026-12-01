/**
 * Razorpay for Routo's Edge Functions (D71). Plain TypeScript with Web Crypto
 * and fetch only, so the same file runs in Deno (the functions) and in Node
 * (the tests). Keys come from the function's environment, never from code.
 */

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  /** Set once a webhook is created in the Razorpay dashboard. */
  webhookSecret: string | null;
  baseUrl: string;
}

const LIVE_KEY = /^rzp_live_/;

/**
 * Razorpay settings from the environment, or null when payments are not set
 * up. Live keys are refused unless ROUTO_ALLOW_LIVE_PAYMENTS is "true", so a
 * test build can never take real money by mistake.
 */
export function razorpayConfigFrom(get: (name: string) => string | undefined): RazorpayConfig | null {
  const keyId = get('RAZORPAY_KEY_ID')?.trim() ?? '';
  const keySecret = get('RAZORPAY_KEY_SECRET')?.trim() ?? '';
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId) || keySecret === '') return null;
  if (LIVE_KEY.test(keyId) && get('ROUTO_ALLOW_LIVE_PAYMENTS') !== 'true') return null;
  return {
    keyId,
    keySecret,
    webhookSecret: get('RAZORPAY_WEBHOOK_SECRET')?.trim() || null,
    baseUrl: get('RAZORPAY_API_BASE')?.trim() || 'https://api.razorpay.com/v1',
  };
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compares two strings in time that does not depend on where they differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Checkout's proof of payment: HMAC-SHA256 of "order_id|payment_id" with the key secret. */
export async function verifyPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string,
): Promise<boolean> {
  return sameText(await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`), signature);
}

/** A webhook's X-Razorpay-Signature: HMAC-SHA256 of the raw body with the webhook secret. */
export async function verifyWebhookSignature(rawBody: string, signature: string, webhookSecret: string): Promise<boolean> {
  return sameText(await hmacSha256Hex(webhookSecret, rawBody), signature);
}

export interface RazorpayOrder {
  id: string;
  amount: number;
  status: string;
}

export interface RazorpayPayment {
  id: string;
  order_id: string;
  amount: number;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method?: string;
}

export interface RazorpayRefund {
  id: string;
  status: 'pending' | 'processed' | 'failed';
}

export interface RazorpayApi {
  createOrder(input: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<RazorpayOrder>;
  fetchPayment(paymentId: string): Promise<RazorpayPayment>;
  capturePayment(paymentId: string, amountPaise: number): Promise<RazorpayPayment>;
  refund(paymentId: string, amountPaise: number, notes: Record<string, string>): Promise<RazorpayRefund>;
}

export class RazorpayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'RazorpayError';
  }
}

/** The few Razorpay API calls Routo makes, with basic auth. */
export function createRazorpayApi(config: Pick<RazorpayConfig, 'keyId' | 'keySecret' | 'baseUrl'>, fetchFn: typeof fetch = fetch): RazorpayApi {
  const auth = `Basic ${btoa(`${config.keyId}:${config.keySecret}`)}`;
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await fetchFn(`${config.baseUrl}${path}`, {
      method,
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await response.json().catch(() => ({}))) as { error?: { description?: string } };
    if (!response.ok) throw new RazorpayError(json.error?.description ?? `Razorpay answered ${response.status}`, response.status);
    return json as T;
  }
  return {
    createOrder: ({ amountPaise, receipt, notes }) =>
      call('POST', '/orders', { amount: amountPaise, currency: 'INR', receipt, notes, payment_capture: 1 }),
    fetchPayment: (paymentId) => call('GET', `/payments/${encodeURIComponent(paymentId)}`),
    capturePayment: (paymentId, amountPaise) =>
      call('POST', `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency: 'INR' }),
    refund: (paymentId, amountPaise, notes) =>
      call('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, speed: 'normal', notes }),
  };
}
