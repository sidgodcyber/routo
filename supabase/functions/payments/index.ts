// Paying for held seats, cancelling bookings and trips (D71 to D73).
import { deps } from '../_shared/deno-deps.ts';
import { handlePayments } from '../_shared/payments.ts';

Deno.serve((req) => handlePayments(req, deps));
