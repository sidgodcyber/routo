/**
 * What the payments Edge Functions are given when they run on Supabase: the
 * database as the service role, the signed-in user from the request, and
 * Razorpay from the function's secrets (D71). Deno only.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import type { Deps } from './payments.ts';
import { createRazorpayApi, razorpayConfigFrom } from './razorpay.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const config = razorpayConfigFrom((name) => Deno.env.get(name));

export const deps: Deps = {
  db,
  async userId(req) {
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    if (token === '') return null;
    const { data } = await db.auth.getUser(token);
    return data.user?.id ?? null;
  },
  razorpay: config === null ? null : { config, api: createRazorpayApi(config) },
};
