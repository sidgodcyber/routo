import { z } from 'zod';

/**
 * What the dashboard needs to reach Supabase: the address and the public anon
 * key, from .env at the repo root. Never the service role key: every query
 * runs as the signed-in staff member, under row level security (D61).
 */
const envSchema = z.object({
  SUPABASE_URL: z.url({ protocol: /^https?$/, error: 'SUPABASE_URL is missing or not a web address' }),
  SUPABASE_ANON_KEY: z.string().trim().min(20, 'SUPABASE_ANON_KEY is missing'),
});

export type SupabaseEnv = { ok: true; url: string; anonKey: string } | { ok: false; problem: string };

export function supabaseEnv(): SupabaseEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = [...new Set(parsed.error.issues.map((i) => i.message))].join('. ');
    return {
      ok: false,
      problem: `${problems}. Set it in .env at the repo root (pnpm exec supabase status shows the local values), then restart pnpm admin.`,
    };
  }
  return { ok: true, url: parsed.data.SUPABASE_URL.replace(/\/+$/, ''), anonKey: parsed.data.SUPABASE_ANON_KEY };
}
