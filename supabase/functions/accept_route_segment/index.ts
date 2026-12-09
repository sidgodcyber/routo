import { UUID, caller, firstRow, json, preflight, refusal } from '../_shared/chain.ts';

interface Input {
  claim_id?: string;
  start_seq?: unknown;
  end_seq?: unknown;
  seats_available?: unknown;
}

interface Accepted {
  segment_id: string;
  price_paise: number;
  claim_active: boolean;
}

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early !== null) return early;
  if (req.method !== 'POST') return refusal('Use POST.', 405);

  const who = await caller(req);
  if (who === null) return refusal('Sign in to accept a chain segment.', 401);

  let body: Input;
  try {
    body = (await req.json()) as Input;
  } catch {
    return refusal('Send a JSON body.');
  }

  const claimId = String(body.claim_id ?? '');
  if (!UUID.test(claimId)) return refusal('Choose a chain route.');
  const startSeq = Number(body.start_seq);
  const endSeq = Number(body.end_seq);
  const seats = Number(body.seats_available ?? 4);
  if (!Number.isInteger(startSeq) || !Number.isInteger(endSeq) || startSeq < 0 || endSeq <= startSeq) {
    return refusal('Choose a segment between two stops.');
  }
  if (!Number.isInteger(seats) || seats < 1 || seats > 6) {
    return refusal('Offer between 1 and 6 seats.');
  }

  const { data, error } = await who.client.rpc('chain_accept_segment', {
    p_claim_id: claimId,
    p_start_seq: startSeq,
    p_end_seq: endSeq,
    p_seats_available: seats,
  });
  if (error !== null) return refusal(error.message);

  const row = firstRow<Accepted>(data);
  if (row === null) return refusal('The segment was not saved.');

  return json(200, {
    success: true,
    segment_id: row.segment_id,
    price_paise: row.price_paise,
    claim_active: row.claim_active,
    message: row.claim_active ? 'Segment accepted; the route is now open for bookings.' : 'Segment accepted.',
  });
});
