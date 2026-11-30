/**
 * The running local Supabase stack (`pnpm db:start`), as the end-to-end tests
 * reach it: over HTTP, like the apps and the admin dashboard will.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface LocalStack {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  /** Headers that act as the service role: bypasses row level security. */
  service: Record<string, string>;
}

/** URL and keys of the running local stack, read from the Supabase CLI. Never printed. */
export function localStack(): LocalStack {
  const result = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'env'], {
    cwd: repoRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const env = parseEnv(result.stdout ?? '');
  if (result.status !== 0 || !env.API_URL || !env.SERVICE_ROLE_KEY || !env.ANON_KEY) {
    throw new Error('The local Supabase stack is not running. Start it with `pnpm db:start`.');
  }
  return {
    url: env.API_URL,
    anonKey: env.ANON_KEY,
    serviceRoleKey: env.SERVICE_ROLE_KEY,
    service: { apikey: env.SERVICE_ROLE_KEY, authorization: `Bearer ${env.SERVICE_ROLE_KEY}` },
  };
}

/** Calls my_account() as the signed-in user, as the apps do after sign-in. */
export async function myAccount(stack: LocalStack, accessToken: string): Promise<unknown> {
  const response = await fetch(`${stack.url}/rest/v1/rpc/my_account`, {
    method: 'POST',
    headers: { apikey: stack.anonKey, authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw new Error(`my_account() failed: HTTP ${response.status}`);
  return response.json();
}

/** Every auth user, through the admin API. Enough for a local stack. */
export async function authUsers(stack: LocalStack): Promise<{ id: string; email?: string; phone?: string }[]> {
  const response = await fetch(`${stack.url}/auth/v1/admin/users?per_page=1000`, { headers: stack.service });
  if (!response.ok) throw new Error(`listing users failed: HTTP ${response.status}`);
  return ((await response.json()) as { users: { id: string; email?: string; phone?: string }[] }).users;
}

export async function deleteAuthUser(stack: LocalStack, id: string): Promise<void> {
  await fetch(`${stack.url}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: stack.service });
}
