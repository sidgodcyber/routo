/**
 * Chain Ride client calls (route claims, driver segment acceptance, and chain
 * ride booking). Calls the Supabase Edge Functions with typed inputs/outputs.
 *
 * The signed-in user comes from the session's JWT; no call takes a passenger
 * or driver id from the app. Booking is a real database booking now, so a
 * retry can use an idempotency key and a cancellation gives the seats back.
 */
import type { RoutoClient } from './auth.ts';

export interface ChainSegment {
  id: string;
  driver_id: string;
  driver_name?: string;
  vehicle_label?: string;
  start_seq: number;
  end_seq: number;
  seats_available: number;
  price_paise: number;
  status: string;
}

export interface ChainClaim {
  id: string;
  origin_hub_id: string;
  destination_hub_id: string;
  origin_name?: string;
  destination_name?: string;
  waypoint_names?: string[];
  waypoints: string[];
  status: string;
  creator_id: string;
  created_at: string;
  segments_count: number;
  available_seats: number;
  price_paise: number;
  /** True when a driver has accepted every hop from the start to the end. */
  covered?: boolean;
  transfer_wait?: string;
  total_duration?: string;
  segments: ChainSegment[];
}

export interface ChainQuote {
  covered: boolean;
  /** The whole chosen journey, per seat. */
  farePaise: number;
  seatsAvailable: number;
  /** The driver segments the quote used; one row per driver leg. */
  segmentIds: string[];
}

export async function fetchAvailableClaims(
  client: RoutoClient,
  filter?: { originHubId?: string; destinationHubId?: string; passengers?: number },
): Promise<ChainClaim[]> {
  const params = new URLSearchParams();
  if (filter?.originHubId) params.set('origin_hub_id', filter.originHubId);
  if (filter?.destinationHubId) params.set('destination_hub_id', filter.destinationHubId);
  if (filter?.passengers) params.set('passenger_count', String(filter.passengers));
  const qs = params.toString();
  const path = qs ? `get_available_claims?${qs}` : 'get_available_claims';

  const { data, error } = await client.functions.invoke<{ success: boolean; claims: ChainClaim[]; message: string }>(path, {
    method: 'GET',
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.message ?? 'Could not load chain rides.');
  return data.claims;
}

export async function createRouteClaim(
  client: RoutoClient,
  input: {
    originHubId: string;
    destinationHubId: string;
    /** Hub ids, or hub names for older screens; the function resolves names. */
    waypoints: string[];
    baseFarePaise: number;
  },
): Promise<{ claimId: string; message: string }> {
  const { data, error } = await client.functions.invoke<{ success: boolean; claim_id: string; message: string }>(
    'create_route_claim',
    {
      body: {
        origin_hub_id: input.originHubId,
        destination_hub_id: input.destinationHubId,
        waypoints: input.waypoints,
        base_fare_paise: input.baseFarePaise,
        per_km_paise: 250,
      },
    },
  );
  if (error) throw error;
  if (!data?.success) throw new Error(data?.message ?? 'Could not create chain route.');
  return { claimId: data.claim_id, message: data.message };
}

export async function acceptRouteSegment(
  client: RoutoClient,
  input: {
    claimId: string;
    startSeq: number;
    endSeq: number;
    seatsAvailable: number;
  },
): Promise<{ segmentId: string; pricePaise: number; claimActive: boolean; message: string }> {
  const { data, error } = await client.functions.invoke<{
    success: boolean;
    segment_id: string;
    price_paise: number;
    claim_active: boolean;
    message: string;
  }>('accept_route_segment', {
    body: {
      claim_id: input.claimId,
      start_seq: input.startSeq,
      end_seq: input.endSeq,
      seats_available: input.seatsAvailable,
    },
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.message ?? 'Could not accept segment.');
  return {
    segmentId: data.segment_id,
    pricePaise: data.price_paise,
    claimActive: data.claim_active,
    message: data.message,
  };
}

export async function bookChainRide(
  client: RoutoClient,
  input: {
    claimId: string;
    alightAtSeq?: number;
    passengerCount?: number;
    /** The same key on a retried tap returns the original booking. */
    idempotencyKey?: string;
  },
): Promise<{ bookingRef: string; farePaise: number; totalPaise: number; message: string }> {
  const { data, error } = await client.functions.invoke<{
    success: boolean;
    booking_ref: string;
    fare_paise: number;
    total_paise: number;
    message: string;
  }>('book_chain_ride', {
    body: {
      claim_id: input.claimId,
      alight_at_seq: input.alightAtSeq,
      passenger_count: input.passengerCount ?? 1,
      idempotency_key: input.idempotencyKey,
    },
  });
  if (error) throw error;
  if (!data?.success) throw new Error(data?.message ?? 'Could not book chain ride.');
  return {
    bookingRef: data.booking_ref,
    farePaise: data.fare_paise,
    totalPaise: data.total_paise,
    message: data.message,
  };
}

/** What a journey on a claim costs and whether every hop has a driver. */
export async function chainQuote(
  client: RoutoClient,
  input: { claimId: string; alightAtSeq?: number; passengerCount?: number },
): Promise<ChainQuote> {
  const { data, error } = await client.rpc('chain_quote' as never, {
    p_claim_id: input.claimId,
    p_alight_seq: input.alightAtSeq,
    p_passenger_count: input.passengerCount ?? 1,
  } as never);
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as
    | { covered: boolean; fare_paise: number; seats_available: number; segment_ids: string[] }
    | undefined;
  if (row === undefined) throw new Error('Could not quote this chain ride.');
  return {
    covered: row.covered,
    farePaise: row.fare_paise,
    seatsAvailable: row.seats_available,
    segmentIds: row.segment_ids ?? [],
  };
}

export async function cancelChainBooking(client: RoutoClient, bookingId: string): Promise<void> {
  const { error } = await client.rpc('chain_cancel_booking' as never, { p_booking_id: bookingId } as never);
  if (error) throw error;
}
