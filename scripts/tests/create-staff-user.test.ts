/**
 * The guards in scripts/create-staff-user.mjs. No Supabase needed: every HTTP
 * call goes to a stub. The end-to-end run against the real auth service is in
 * e2e/staff-user.test.ts.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MIN_PASSWORD_LENGTH,
  StaffUserError,
  confirmationFor,
  isLocal,
  parseOptions,
  run,
} from '../lib/staff-user.mjs';

const SERVICE_KEY = 'sb_secret_test-key-that-must-never-be-printed';
const HOSTED = 'https://abcdefghijklmnopqrst.supabase.co';
const LOCAL = 'http://127.0.0.1:54321';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'routo-staff-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function envFile(contents: string): Promise<string> {
  const path = join(dir, `${crypto.randomUUID()}.env`);
  await writeFile(path, contents);
  return path;
}

type Call = { url: string; method: string; body: unknown };

/** A Supabase stand-in: no users exist yet, and every write succeeds. */
function stubSupabase() {
  const calls: Call[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.includes('/auth/v1/admin/users') && method === 'GET') return Response.json({ users: [] });
    if (url.includes('/auth/v1/admin/users')) {
      return Response.json({ id: crypto.randomUUID(), email: 'x', app_metadata: { routo_staff: true } });
    }
    if (url.includes('/rest/v1/user_roles')) return Response.json([{}], { status: 201 });
    return new Response(null, { status: 201 });
  }) as typeof globalThis.fetch;
  return { calls, fetch };
}

function answers(visible: string[], hidden: string[]) {
  const asked: string[] = [];
  return {
    asked,
    prompt: {
      visible: async (q: string) => {
        asked.push(q);
        return visible.shift() ?? '';
      },
      hidden: async (q: string) => {
        asked.push(q);
        return hidden.shift() ?? '';
      },
    },
  };
}

const goodPassword = 'correct horse battery';

async function attempt(argv: string[], env: string, visible: string[] = [], hidden: string[] = [goodPassword, goodPassword]) {
  const supabase = stubSupabase();
  const { prompt, asked } = answers(visible, hidden);
  const lines: string[] = [];
  let error: unknown;
  try {
    await run(argv, await envFile(env), { prompt, fetch: supabase.fetch, log: (l) => lines.push(l) });
  } catch (e) {
    error = e;
  }
  return { error: error as Error | undefined, calls: supabase.calls, asked, lines };
}

const env = (url: string) => `SUPABASE_URL=${url}\nSUPABASE_SERVICE_ROLE_KEY=${SERVICE_KEY}\n`;
const args = ['--email', 'Ops@Routo.test', '--role', 'admin'];

describe('arguments', () => {
  it('normalises the email and reads the role', () => {
    expect(parseOptions(args)).toEqual({ email: 'ops@routo.test', role: 'admin', allowRemote: false });
  });

  it.each([['--password', 'hunter2hunter2'], ['--password=hunter2hunter2']])(
    'refuses a password on the command line (%s)',
    (...extra) => {
      expect(() => parseOptions([...args, ...extra])).toThrow(/terminal history/);
    },
  );

  it.each([
    [['--role', 'admin'], /--email is required/],
    [['--email', 'ops@routo.test'], /--role is required/],
    [['--email', 'not-an-email', '--role', 'admin'], /not an email address/],
    [['--email', 'ops@routo.test', '--role', 'passenger'], /must be one of: admin/],
    [[...args, '--force'], /Unknown option/],
  ])('refuses %j', (argv, message) => {
    expect(() => parseOptions(argv)).toThrow(message);
  });
});

describe('.env', () => {
  it('explains a missing file', async () => {
    const supabase = stubSupabase();
    const { prompt } = answers([], []);
    await expect(
      run(args, join(dir, 'missing.env'), { prompt, fetch: supabase.fetch, log: () => {} }),
    ).rejects.toThrow(/Copy .env.example to .env/);
    expect(supabase.calls).toEqual([]);
  });

  it('names a missing key without guessing one', async () => {
    const { error, calls } = await attempt(args, `SUPABASE_URL=${LOCAL}\n`);
    expect(error?.message).toMatch(/SUPABASE_SERVICE_ROLE_KEY is not set/);
    expect(calls).toEqual([]);
  });

  it('reads the file only, not the shell environment', async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'from-the-shell';
    try {
      const { error } = await attempt(args, `SUPABASE_URL=${LOCAL}\n`);
      expect(error?.message).toMatch(/SUPABASE_SERVICE_ROLE_KEY is not set/);
    } finally {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
  });
});

describe('which project', () => {
  it.each([
    ['http://127.0.0.1:54321', true],
    ['http://localhost:54321', true],
    ['http://[::1]:54321', true],
    [HOSTED, false],
    ['http://127.0.0.1.example.com', false],
  ])('%s is local: %s', (url, local) => {
    expect(isLocal(new URL(url))).toBe(local);
  });

  it('asks for the project ref of a hosted project, or the host name otherwise', () => {
    expect(confirmationFor(new URL(HOSTED))).toBe('abcdefghijklmnopqrst');
    expect(confirmationFor(new URL('https://db.example.com'))).toBe('db.example.com');
  });

  it('refuses a remote project without --allow-remote, before any request', async () => {
    const { error, calls, asked } = await attempt(args, env(HOSTED));
    expect(error?.message).toMatch(/not the local stack.*--allow-remote/);
    expect(calls).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('refuses a remote project when the typed ref does not match', async () => {
    const { error, calls } = await attempt([...args, '--allow-remote'], env(HOSTED), ['abcdefghijklmnopqrsX']);
    expect(error?.message).toMatch(/did not match/);
    expect(calls).toEqual([]);
  });

  it('goes ahead on a remote project once the ref is typed', async () => {
    const { error, calls, asked } = await attempt([...args, '--allow-remote'], env(HOSTED), [' abcdefghijklmnopqrst ']);
    expect(error).toBeUndefined();
    expect(asked[0]).toMatch(/REMOTE project abcdefghijklmnopqrst\.supabase\.co/);
    expect(calls[0]?.url).toMatch(/^https:\/\/abcdefghijklmnopqrst\.supabase\.co\/auth\/v1\/admin\/users/);
  });

  it('does not ask for confirmation on the local stack', async () => {
    const { error, asked } = await attempt(args, env(LOCAL));
    expect(error).toBeUndefined();
    expect(asked.every((q) => !/REMOTE/.test(q))).toBe(true);
  });
});

describe('password', () => {
  it(`refuses fewer than ${MIN_PASSWORD_LENGTH} characters, before creating anything`, async () => {
    const { error, calls } = await attempt(args, env(LOCAL), [], ['short-pass1', 'short-pass1']);
    expect(error?.message).toMatch(/at least 12 characters/);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('refuses when the two entries differ', async () => {
    const { error, calls } = await attempt(args, env(LOCAL), [], [goodPassword, `${goodPassword}!`]);
    expect(error?.message).toMatch(/did not match/);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('is asked at the hidden prompt and sent only to the auth service', async () => {
    const { error, calls } = await attempt(args, env(LOCAL));
    expect(error).toBeUndefined();
    const withPassword = calls.filter((c) => JSON.stringify(c.body ?? '').includes(goodPassword));
    expect(withPassword.map((c) => [c.method, new URL(c.url).pathname])).toEqual([['POST', '/auth/v1/admin/users']]);
  });
});

describe('what it writes', () => {
  it('creates a confirmed staff user, grants the role, then writes one audit entry', async () => {
    const { error, calls, lines } = await attempt(args, env(LOCAL));
    expect(error).toBeUndefined();
    const writes = calls.filter((c) => c.method === 'POST');
    expect(writes.map((c) => new URL(c.url).pathname)).toEqual([
      '/auth/v1/admin/users',
      '/rest/v1/user_roles',
      '/rest/v1/audit_log',
    ]);
    expect(writes[0]?.body).toMatchObject({ email: 'ops@routo.test', email_confirm: true, app_metadata: { routo_staff: true } });
    expect(writes[2]?.body).toMatchObject({ actor_id: null, action: 'staff.create', entity: 'user_roles' });
    // The log is append-only, so it never holds the email (D62).
    expect(JSON.stringify(writes[2]?.body)).not.toContain('ops@routo.test');
    expect(lines[0]).toMatch(/^Created ops@routo\.test on the local stack and granted admin/);
  });
});

describe('the service role key', () => {
  it('never appears in output or error messages', async () => {
    const results = await Promise.all([
      attempt(args, env(LOCAL)),
      attempt(args, env(HOSTED)),
      attempt([...args, '--allow-remote'], env(HOSTED), ['wrong']),
      attempt(args, env(LOCAL), [], ['short', 'short']),
      attempt(args, `SUPABASE_URL=not a url\nSUPABASE_SERVICE_ROLE_KEY=${SERVICE_KEY}\n`),
    ]);
    for (const { error, lines, asked } of results) {
      const printed = [error?.message ?? '', ...lines, ...asked].join('\n');
      expect(printed).not.toContain(SERVICE_KEY);
    }
    expect(results.some((r) => r.error instanceof StaffUserError)).toBe(true);
  });
});
