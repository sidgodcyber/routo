import { describe, expect, it } from 'vitest';
import { type CheckoutOrder, checkoutPage, isAppLink, parseCheckoutMessage } from './payments.ts';

const order: CheckoutOrder = {
  keyId: 'rzp_test_Routo',
  orderId: 'order_1',
  amountPaise: 130_000,
  currency: 'INR',
  bookingCode: 'RTABC234',
  prefill: { name: 'Neha</script><script>alert(1)</script>', contact: '+919999900007' },
  holdExpiresAt: '2026-12-04T10:00:00Z',
};

describe('checkoutPage', () => {
  it('opens Checkout for the order, with nothing in the order able to end the script', () => {
    const page = checkoutPage(order, 'Seats 2A, 2B');
    expect(page).toContain('https://checkout.razorpay.com/v1/checkout.js');
    expect(page).toContain('"order_id":"order_1"');
    expect(page).toContain('"amount":130000');
    // Only the two script tags the page itself writes.
    expect(page.match(/<\/script>/g)).toHaveLength(2);
    expect(page).toContain('Neha\\u003c/script>');
  });
});

describe('parseCheckoutMessage', () => {
  it('reads what the checkout page posts, and nothing else', () => {
    expect(
      parseCheckoutMessage(JSON.stringify({ type: 'success', razorpay_order_id: 'o', razorpay_payment_id: 'p', razorpay_signature: 's' })),
    ).toEqual({ type: 'success', razorpay_order_id: 'o', razorpay_payment_id: 'p', razorpay_signature: 's' });
    expect(parseCheckoutMessage(JSON.stringify({ type: 'failed', description: 'Card declined' }))).toEqual({ type: 'failed', description: 'Card declined' });
    expect(parseCheckoutMessage(JSON.stringify({ type: 'dismissed' }))).toEqual({ type: 'dismissed' });
    expect(parseCheckoutMessage(JSON.stringify({ type: 'success', razorpay_order_id: 'o' }))).toBeNull();
    expect(parseCheckoutMessage('not json')).toBeNull();
  });
});

describe('isAppLink', () => {
  it('sends UPI app links to the phone and keeps web pages in the WebView', () => {
    expect(isAppLink('upi://pay?pa=x@upi')).toBe(true);
    expect(isAppLink('intent://pay#Intent;scheme=upi;end')).toBe(true);
    expect(isAppLink('https://api.razorpay.com/v1/payments')).toBe(false);
    expect(isAppLink('about:blank')).toBe(false);
  });
});
