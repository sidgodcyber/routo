import { UUID, caller, firstRow, json, preflight, refusal } from '../_shared/chain.ts';

interface Input {
  claim_id?: string;
  alight_at_seq?: unknown;
  passenger_count?: unknown;
  idempotency_key?: unknown;
}

interface Booked {
  booking_id: string;
  booking_code: string;
  total_paise: number;
  fare_paise: number;
  segment_count: number;
}

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early !== null) return early;
  if (req.method !== 'POST') return refusal('Use POST.', 405);

  const who = await caller(req);
  if (who === null) return refusal('Sign in to book a chain ride.', 401);

  let body: Input;
  try {
    body = (await req.json()) as Input;
  } catch {
    return refusal('Send a JSON body.');
  }

  const claimId = String(body.claim_id ?? '');
  if (!UUID.test(claimId)) return refusal('Choose a chain route.');

  const alight = body.alight_at_seq === undefined || body.alight_at_seq === null ? null : Number(body.alight_at_seq);
  if (alight !== null && (!Number.isInteger(alight) || alight < 1)) {
    return refusal('Choose a stop on this route.');
  }
  const passengers = body.passenger_count === undefined ? 1 : Number(body.passenger_count);
  if (!Number.isInteger(passengers) || passengers < 1 || passengers > 6) {
    return refusal('Choose between 1 and 6 passengers.');
  }
  const key = body.idempotency_key === undefined || body.idempotency_key === null
    ? null
    : String(body.idempotency_key).trim();
  if (key !== null && (key.length === 0 || key.length > 100)) {
    return refusal('Invalid booking request.');
  }

  const { data, error } = await who.client.rpc('chain_book_ride', {
    p_claim_id: claimId,
    p_alight_seq: alight,
    p_passenger_count: passengers,
    p_idempotency_key: key,
  });
  if (error !== null) return refusal(error.message);

  const row = firstRow<Booked>(data);
  if (row === null) return refusal('The chain ride was not booked.');

  return json(200, {
    success: true,
    booking_id: row.booking_id,
    booking_ref: row.booking_code,
    fare_paise: row.fare_paise,
    total_paise: row.total_paise,
    segment_count: row.segment_count,
    message: 'Chain ride booked.',
  });
});
