import { UUID, caller, firstRow, json, preflight, refusal } from '../_shared/chain.ts';

interface SegmentRow {
  id: string;
  driver_id: string;
  start_seq: number;
  end_seq: number;
  seats_available: number;
  price_paise: number;
  status: string;
}

interface ClaimRow {
  id: string;
  origin_hub_id: string;
  destination_hub_id: string;
  waypoints: unknown;
  fare_config: { base_fare_paise?: number } | null;
  status: string;
  creator_id: string;
  created_at: string;
  route_claim_segments: SegmentRow[] | null;
}

interface QuoteRow {
  covered: boolean;
  fare_paise: number;
  seats_available: number;
  segment_ids: string[];
}

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early !== null) return early;
  if (req.method !== 'GET') return refusal('Use GET.', 405);

  const who = await caller(req);
  if (who === null) return refusal('Sign in to see chain routes.', 401);

  const url = new URL(req.url);
  const origin = url.searchParams.get('origin_hub_id');
  const destination = url.searchParams.get('destination_hub_id');
  const passengerCount = Math.max(1, Math.min(6, Number(url.searchParams.get('passenger_count') ?? '1') || 1));

  let query = who.client
    .from('route_claims')
    .select(
      'id, origin_hub_id, destination_hub_id, waypoints, fare_config, status, creator_id, created_at, ' +
        'route_claim_segments (id, driver_id, start_seq, end_seq, seats_available, price_paise, status)',
    )
    .in('status', ['pending', 'active']);

  if (origin !== null && UUID.test(origin)) query = query.eq('origin_hub_id', origin);
  if (destination !== null && UUID.test(destination)) query = query.eq('destination_hub_id', destination);

  const { data, error } = await query.order('created_at', { ascending: false });
  if (error !== null) return refusal(error.message);

  const claims = (data ?? []) as unknown as ClaimRow[];

  // Names for every hub the list mentions. A claim from the first cut may
  // still hold names instead of ids, so only real uuids are looked up.
  const hubIds = new Set<string>();
  const addHub = (value: unknown) => {
    if (typeof value === 'string' && UUID.test(value)) hubIds.add(value);
  };
  for (const claim of claims) {
    addHub(claim.origin_hub_id);
    addHub(claim.destination_hub_id);
    if (Array.isArray(claim.waypoints)) claim.waypoints.forEach(addHub);
  }

  const hubNames = new Map<string, string>();
  if (hubIds.size > 0) {
    const { data: hubs } = await who.client.from('hubs').select('id, name').in('id', [...hubIds]);
    for (const hub of (hubs ?? []) as { id: string; name: string }[]) hubNames.set(hub.id, hub.name);
  }
  const hubName = (value: unknown): string => {
    if (typeof value !== 'string') return '';
    return hubNames.get(value) ?? value;
  };

  const out = [] as Record<string, unknown>[];
  for (const claim of claims) {
    const segments = claim.route_claim_segments ?? [];
    const waypoints = Array.isArray(claim.waypoints) ? (claim.waypoints as unknown[]) : [];
    const hops = Math.max(1, waypoints.length - 1);

    let quote: QuoteRow | null = null;
    const quoted = await who.client.rpc('chain_quote', {
      p_claim_id: claim.id,
      p_alight_seq: hops,
      p_passenger_count: passengerCount,
    });
    if (quoted.error === null) quote = firstRow<QuoteRow>(quoted.data);

    const seats = segments.length === 0 ? 0 : Math.min(...segments.map((segment) => segment.seats_available));
    const price = quote !== null && quote.covered
      ? quote.fare_paise
      : (claim.fare_config?.base_fare_paise ?? segments.reduce((sum, segment) => sum + segment.price_paise, 0) || 65000);

    out.push({
      id: claim.id,
      origin_hub_id: claim.origin_hub_id,
      destination_hub_id: claim.destination_hub_id,
      origin_name: hubName(claim.origin_hub_id),
      destination_name: hubName(claim.destination_hub_id),
      waypoints,
      waypoint_names: waypoints.map(hubName),
      status: claim.status,
      creator_id: claim.creator_id,
      created_at: claim.created_at,
      segments_count: segments.length,
      available_seats: seats,
      price_paise: price,
      covered: quote?.covered ?? false,
      segments,
    });
  }

  const shown = out.filter((claim) => {
    const count = Number(claim.segments_count);
    const seats = Number(claim.available_seats);
    return count === 0 || seats >= passengerCount;
  });

  return json(200, {
    success: true,
    claims: shown,
    message: `Found ${shown.length} available route claims`,
  });
});
