/**
 * scripts/create-staff-user.mjs against the real local Supabase stack: the
 * account it makes can sign in the way the admin dashboard will, and running
 * it again changes nothing.
 *
 * Needs `pnpm db:start`. Run with `pnpm test:scripts:supabase`.
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountSchema, isAdmin, staffSignInSchema } from '../../packages/shared/src/auth.ts';
import { run } from '../lib/staff-user.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** URL and keys of the running local stack, read from the Supabase CLI. */
function localStack() {
  const result = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'env'], {
    cwd: repoRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const env = parseEnv(result.stdout ?? '');
  if (result.status !== 0 || !env.API_URL || !env.SERVICE_ROLE_KEY || !env.ANON_KEY) {
    throw new Error('The local Supabase stack is not running. Start it with `pnpm db:start`.');
  }
  return { url: env.API_URL, serviceRoleKey: env.SERVICE_ROLE_KEY, anonKey: env.ANON_KEY };
}

const stack = localStack();
const email = `staff-${crypto.randomUUID()}@routo.test`;
const password = `test-password-${crypto.randomUUID()}`;
const service = { apikey: stack.serviceRoleKey, authorization: `Bearer ${stack.serviceRoleKey}` };

let dir: string;
let envPath: string;
let userId: string | undefined;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'routo-staff-'));
  envPath = join(dir, '.env');
  await writeFile(envPath, `SUPABASE_URL=${stack.url}\nSUPABASE_SERVICE_ROLE_KEY=${stack.serviceRoleKey}\n`);
});

afterAll(async () => {
  if (userId) {
    await fetch(`${stack.url}/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers: service });
  }
  await rm(dir, { recursive: true, force: true });
});

/** Runs the script as `pnpm staff:create --email <email> --role admin` would. */
async function createStaff(passwords: string[]) {
  const hidden = [...passwords];
  const asked: string[] = [];
  const lines: string[] = [];
  const outcome = await run(['--email', email, '--role', 'admin'], envPath, {
    prompt: {
      visible: async () => {
        throw new Error('the local stack must not ask for confirmation');
      },
      hidden: async (q) => {
        asked.push(q);
        const next = hidden.shift();
        if (next === undefined) throw new Error(`unexpected password prompt: ${q}`);
        return next;
      },
    },
    fetch: globalThis.fetch,
    log: (line) => lines.push(line),
  });
  return { outcome, asked, lines };
}

async function rest<T>(path: string): Promise<T> {
  const response = await fetch(`${stack.url}/rest/v1/${path}`, { headers: service });
  expect(response.status).toBe(200);
  return (await response.json()) as T;
}

async function authUsersWithEmail(): Promise<number> {
  const response = await fetch(`${stack.url}/auth/v1/admin/users?per_page=1000`, { headers: service });
  const { users } = (await response.json()) as { users: { email?: string }[] };
  return users.filter((u) => u.email === email).length;
}

/** Signs in exactly as the admin dashboard will: email and password, then my_account(). */
async function signInToDashboard(credentials: { email: string; password: string }) {
  const form = staffSignInSchema.parse(credentials);
  const token = await fetch(`${stack.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: stack.anonKey, 'content-type': 'application/json' },
    body: JSON.stringify(form),
  });
  if (!token.ok) return { signedIn: false as const, status: token.status };

  const { access_token } = (await token.json()) as { access_token: string };
  const asUser = { apikey: stack.anonKey, authorization: `Bearer ${access_token}` };
  const account = await fetch(`${stack.url}/rest/v1/rpc/my_account`, {
    method: 'POST',
    headers: { ...asUser, 'content-type': 'application/json' },
    body: '{}',
  });
  expect(account.status).toBe(200);
  // An admin-only read the dashboard relies on.
  const audit = await fetch(`${stack.url}/rest/v1/audit_log?select=id&limit=1`, { headers: asUser });
  return {
    signedIn: true as const,
    account: accountSchema.parse(await account.json()),
    canReadAuditLog: audit.status === 200 && ((await audit.json()) as unknown[]).length > 0,
  };
}

describe('pnpm staff:create on the local stack', () => {
  it('creates an admin who can sign in to the admin dashboard', async () => {
    const { outcome, asked, lines } = await createStaff([password, password]);
    userId = outcome.userId;

    expect(outcome).toMatchObject({ createdUser: true, addedRole: true });
    expect(asked).toHaveLength(2);
    expect(lines[0]).toMatch(/^Created staff-.*@routo\.test on the local stack and granted admin/);

    const session = await signInToDashboard({ email, password });
    expect(session.signedIn).toBe(true);
    if (!session.signedIn) return;
    expect(isAdmin(session.account)).toBe(true);
    // A staff account is not a passenger account.
    expect(session.account.roles).toEqual(['admin']);
    expect(session.account.phone).toBeNull();
    expect(session.canReadAuditLog).toBe(true);
  });

  it('a public email sign-up is still refused', async () => {
    const outsider = `outsider-${crypto.randomUUID()}@routo.test`;
    const signup = await fetch(`${stack.url}/auth/v1/signup`, {
      method: 'POST',
      headers: { apikey: stack.anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email: outsider, password: `pw-${crypto.randomUUID()}` }),
    });
    expect(signup.ok).toBe(false);
    const response = await fetch(`${stack.url}/auth/v1/admin/users?per_page=1000`, { headers: service });
    const { users } = (await response.json()) as { users: { email?: string }[] };
    expect(users.some((u) => u.email === outsider)).toBe(false);
  });

  it('refuses a wrong password', async () => {
    const session = await signInToDashboard({ email, password: `${password}-wrong` });
    expect(session).toMatchObject({ signedIn: false, status: 400 });
  });

  it('wrote one audit entry for the new admin', async () => {
    const entries = await rest<{ action: string; actor_id: string | null; after: Record<string, unknown> }[]>(
      `audit_log?entity_id=eq.${userId}&select=action,actor_id,after`,
    );
    expect(entries).toEqual([
      {
        action: 'staff.create',
        actor_id: null,
        after: { email, role: 'admin', created_user: true, source: 'scripts/create-staff-user.mjs' },
      },
    ]);
  });

  it('running it again creates no duplicates and does not ask for a password', async () => {
    const { outcome, asked, lines } = await createStaff([]);

    expect(outcome).toEqual({ userId, createdUser: false, addedRole: false });
    expect(asked).toEqual([]);
    expect(lines[0]).toMatch(/already has admin on the local stack\. Nothing changed\./);

    expect(await authUsersWithEmail()).toBe(1);
    expect(await rest<unknown[]>(`user_roles?user_id=eq.${userId}`)).toHaveLength(1);
    expect(await rest<unknown[]>(`audit_log?entity_id=eq.${userId}`)).toHaveLength(1);

    // The original password still works: an existing user is never reset.
    expect(await signInToDashboard({ email, password })).toMatchObject({ signedIn: true });
  });

  it('adds only the missing role when the user already exists', async () => {
    const removed = await fetch(`${stack.url}/rest/v1/user_roles?user_id=eq.${userId}&role=eq.admin`, {
      method: 'DELETE',
      headers: service,
    });
    expect(removed.status).toBe(204);

    const { outcome, asked } = await createStaff([]);
    expect(outcome).toEqual({ userId, createdUser: false, addedRole: true });
    expect(asked).toEqual([]);

    expect(await authUsersWithEmail()).toBe(1);
    expect(await rest<{ role: string }[]>(`user_roles?user_id=eq.${userId}&select=role`)).toEqual([{ role: 'admin' }]);
    const actions = await rest<{ action: string }[]>(`audit_log?entity_id=eq.${userId}&select=action&order=id`);
    expect(actions.map((a) => a.action)).toEqual(['staff.create', 'role.grant']);
  });
});
