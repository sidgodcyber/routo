import { z } from 'zod';

/**
 * Where the apps find Supabase. Each app's app.config.ts copies these from
 * EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in the repo's
 * .env into `extra`, and the app reads them back with expo-constants.
 */
export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

const extraSchema = z.object({
  supabaseUrl: z.url({ protocol: /^https?$/, error: 'EXPO_PUBLIC_SUPABASE_URL is missing or not a web address' }),
  supabaseAnonKey: z.string().trim().min(20, 'EXPO_PUBLIC_SUPABASE_ANON_KEY is missing'),
});

export type ConfigResult = { ok: true; config: SupabaseConfig } | { ok: false; problem: string };

export function readSupabaseConfig(extra: unknown): ConfigResult {
  const parsed = extraSchema.safeParse(extra ?? {});
  if (!parsed.success) {
    const problems = [...new Set(parsed.error.issues.map((i) => i.message))].join('. ');
    return { ok: false, problem: `${problems}. Set it in .env at the repo root, then restart it with \`pnpm passenger --clear\` or \`pnpm driver --clear\`.` };
  }
  return { ok: true, config: { url: parsed.data.supabaseUrl.replace(/\/+$/, ''), anonKey: parsed.data.supabaseAnonKey } };
}

/** 127.0.0.1 and localhost mean the phone itself, not the computer running Supabase. */
export function isLoopback(url: string): boolean {
  const host = new URL(url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}
