import 'server-only';
import type { Database } from '@routo/shared';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { AdminClient } from './kyc-review.ts';
import { supabaseEnv } from './env.ts';

/**
 * A Supabase client signed in as the staff member whose session cookie came
 * with the request. Server components and server actions only.
 */
export async function serverClient(): Promise<AdminClient> {
  const env = supabaseEnv();
  if (!env.ok) throw new Error(env.problem);
  const store = await cookies();
  return createServerClient<Database>(env.url, env.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server components cannot set cookies; proxy.ts refreshes the session instead.
        }
      },
    },
  });
}
