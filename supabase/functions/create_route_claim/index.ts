import { UUID, caller, firstRow, json, preflight, refusal } from '../_shared/chain.ts';

interface Input {
  origin_hub_id?: string;
  destination_hub_id?: string;
  waypoints?: unknown;
  base_fare_paise?: unknown;
  per_km_paise?: unknown;
  fare_config?: { base_fare_paise?: unknown; per_km_paise?: unknown };
}

function positive(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : fallback;
}

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early !== null) return early;
  if (req.method !== 'POST') return refusal('Use POST.', 405);

  const who = await caller(req);
  if (who === null) return refusal('Sign in to request a chain route.', 401);

  let body: Input;
  try {
    body = (await req.json()) as Input;
  } catch {
    return refusal('Send a JSON body.');
  }

  const origin = String(body.origin_hub_id ?? '');
  const destination = String(body.destination_hub_id ?? '');
  if (!UUID.test(origin) || !UUID.test(destination)) {
    return refusal('Choose an origin and a destination hub.');
  }
  if (origin === destination) {
    return refusal('Choose a different destination hub.');
  }
  if (!Array.isArray(body.waypoints)) {
    return refusal('Waypoints must be a list of hubs.');
  }

  const fare = body.fare_config ?? {};
  const baseFarePaise = positive(body.base_fare_paise ?? fare.base_fare_paise, 65000);
  const perKmPaise = positive(body.per_km_paise ?? fare.per_km_paise, 250);
  if (baseFarePaise < 10000 || baseFarePaise > 10000000) {
    return refusal('Enter a target fare between ₹100 and ₹1,00,000.');
  }

  // The app now sends hub ids. Older builds send hub names, so resolve those
  // here instead of rejecting a request that is otherwise fine.
  const raw = body.waypoints.map((value) => String(value)).filter((value) => value !== '');
  const waypointIds: string[] = [];
  const names: string[] = [];
  for (const value of raw) {
    if (UUID.test(value)) waypointIds.push(value);
    else names.push(value);
  }

  if (names.length > 0) {
    const { data, error } = await who.client.from('hubs').select('id, name, slug').eq('is_active', true);
    if (error !== null) return refusal('Could not read the hubs.');
    const byName = new Map<string, string>();
    for (const hub of (data ?? []) as { id: string; name: string; slug: string }[]) {
      byName.set(hub.name.toLowerCase(), hub.id);
      byName.set(hub.slug.toLowerCase(), hub.id);
    }
    for (const name of names) {
      const id = byName.get(name.toLowerCase());
      if (id === undefined) return refusal(`Waypoint "${name}" is not a hub.`);
      waypointIds.push(id);
    }
  }

  const { data, error } = await who.client.rpc('chain_create_claim', {
    p_origin_hub_id: origin,
    p_destination_hub_id: destination,
    p_waypoints: waypointIds,
    p_base_fare_paise: baseFarePaise,
    p_per_km_paise: perKmPaise,
  });
  if (error !== null) return refusal(error.message);

  const claimId = typeof data === 'string' ? data : firstRow<{ chain_create_claim: string }>(data)?.chain_create_claim;
  if (claimId === undefined || claimId === null) return refusal('The route was not saved.');

  return json(200, { success: true, claim_id: claimId, message: 'Chain route requested.' });
});
