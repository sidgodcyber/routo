import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createRazorpayApi, razorpayConfigFrom, verifyPaymentSignature, verifyWebhookSignature } from './razorpay.ts';

const env = (values: Record<string, string>) => (name: string) => values[name];

describe('razorpayConfigFrom', () => {
  it('needs a key id and secret, and reads the webhook secret and API address if set', () => {
    expect(razorpayConfigFrom(env({}))).toBeNull();
    expect(razorpayConfigFrom(env({ RAZORPAY_KEY_ID: 'rzp_test_', RAZORPAY_KEY_SECRET: 's' }))).toBeNull();
    expect(razorpayConfigFrom(env({ RAZORPAY_KEY_ID: 'rzp_test_Abc123', RAZORPAY_KEY_SECRET: ' ' }))).toBeNull();
    expect(razorpayConfigFrom(env({ RAZORPAY_KEY_ID: 'rzp_test_Abc123', RAZORPAY_KEY_SECRET: 'secret' }))).toEqual({
      keyId: 'rzp_test_Abc123',
      keySecret: 'secret',
      webhookSecret: null,
      baseUrl: 'https://api.razorpay.com/v1',
    });
  });

  it('refuses live keys unless live payments are switched on deliberately', () => {
    const live = { RAZORPAY_KEY_ID: 'rzp_live_Abc123', RAZORPAY_KEY_SECRET: 'secret' };
    expect(razorpayConfigFrom(env(live))).toBeNull();
    expect(razorpayConfigFrom(env({ ...live, ROUTO_ALLOW_LIVE_PAYMENTS: 'true' }))?.keyId).toBe('rzp_live_Abc123');
  });
});

describe('signatures', () => {
  const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');

  it('accepts Checkout\'s signature of "order_id|payment_id" and nothing else', async () => {
    const good = hmac('key_secret', 'order_1|pay_1');
    expect(await verifyPaymentSignature('order_1', 'pay_1', good, 'key_secret')).toBe(true);
    expect(await verifyPaymentSignature('order_1', 'pay_2', good, 'key_secret')).toBe(false);
    expect(await verifyPaymentSignature('order_1', 'pay_1', good, 'other_secret')).toBe(false);
    expect(await verifyPaymentSignature('order_1', 'pay_1', '', 'key_secret')).toBe(false);
  });

  it('accepts a webhook only with the signature of its exact body', async () => {
    const body = '{"event":"payment.captured"}';
    expect(await verifyWebhookSignature(body, hmac('wh', body), 'wh')).toBe(true);
    expect(await verifyWebhookSignature(`${body} `, hmac('wh', body), 'wh')).toBe(false);
  });
});

describe('createRazorpayApi', () => {
  it('calls the API with basic auth, in paise, auto-capturing orders', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: 'order_9', amount: 65000, status: 'created' }), { status: 200 });
    }) as unknown as typeof fetch;
    const api = createRazorpayApi({ keyId: 'rzp_test_K', keySecret: 'S', baseUrl: 'https://rzp.test/v1' }, fetchFn);

    expect(await api.createOrder({ amountPaise: 65000, receipt: 'RTABC123', notes: { booking_id: 'b' } })).toMatchObject({ id: 'order_9' });
    expect(calls[0]!.url).toBe('https://rzp.test/v1/orders');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa('rzp_test_K:S')}`);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      amount: 65000,
      currency: 'INR',
      receipt: 'RTABC123',
      notes: { booking_id: 'b' },
      payment_capture: 1,
    });
  });

  it('turns an API error into its description', async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ error: { description: 'The api key provided is invalid' } }), { status: 401 })) as unknown as typeof fetch;
    const api = createRazorpayApi({ keyId: 'rzp_test_K', keySecret: 'S', baseUrl: 'https://rzp.test/v1' }, fetchFn);
    await expect(api.fetchPayment('pay_1')).rejects.toMatchObject({ message: 'The api key provided is invalid', status: 401 });
  });
});
