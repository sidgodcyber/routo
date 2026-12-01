// Razorpay's notifications about payments and refunds, signed with the webhook secret (D72).
import { deps } from '../_shared/deno-deps.ts';
import { handleWebhook } from '../_shared/payments.ts';

Deno.serve((req) => handleWebhook(req, deps));
