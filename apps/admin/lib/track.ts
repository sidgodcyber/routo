import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@routo/shared';
import { supabaseEnv } from './env.ts';

/**
 * What a family link shows (D80). Read with the public anon key and no
 * session: share_link_view() returns only what the link's token allows, and
 * nothing once the link has expired or been revoked.
 */
export interface SharedTrip {
  expires_at: string;
  origin: string;
  destination: string;
  departure_at: string;
  driver_name: string;
  vehicle: { make: string; model: string; color: string | null; registration: string };
  pickup: { hub: string; at: string; lat: number; lng: number };
  drop: { hub: string; at: string; lat: number; lng: number };
  live: {
    status: 'scheduled' | 'booking_closed' | 'in_progress' | 'completed' | 'cancelled' | 'draft';
    started_at: string | null;
    ended_at: string | null;
    position: { lat: number; lng: number; recorded_at: string; speed_mps: number | null } | null;
    trail: [number, number][];
  };
}

/** Tokens are 64 hex characters; anything else is not looked up at all. */
export function isShareToken(token: string): boolean {
  return /^[0-9a-f]{64}$/.test(token);
}

export async function fetchSharedTrip(token: string): Promise<SharedTrip | null> {
  if (!isShareToken(token)) return null;
  const env = supabaseEnv();
  if (!env.ok) throw new Error(env.problem);
  const client = createClient<Database>(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc('share_link_view', { p_token: token });
  if (error) throw error;
  return (data as SharedTrip | null) ?? null;
}
