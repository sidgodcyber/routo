/**
 * Chain Ride Edge Functions share this: CORS, JSON replies, and the caller.
 *
 * Every chain mutation runs as the signed-in user. The functions never accept
 * a passenger or driver id from the request body; the database reads
 * auth.uid() from the caller's JWT instead.
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

export function refusal(message: string, status = 400): Response {
  return json(status, { success: false, message });
}

export function preflight(req: Request): Response | null {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  return null;
}

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

export interface Caller {
  client: SupabaseClient;
  userId: string;
}

/**
 * The user behind the request's Bearer token, or null when it is missing or
 * invalid. The returned client carries the same token, so auth.uid() works
 * inside the database functions and RLS still applies.
 */
export async function caller(req: Request): Promise<Caller | null> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (token === '') return null;

  const { data, error } = await admin.auth.getUser(token);
  if (error !== null || data.user === null) return null;

  const client = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
  return { client, userId: data.user.id };
}

/** The one row a returns-table RPC returned, or null. */
export function firstRow<T>(data: unknown): T | null {
  if (Array.isArray(data)) return (data[0] as T | undefined) ?? null;
  return (data as T | null) ?? null;
}
