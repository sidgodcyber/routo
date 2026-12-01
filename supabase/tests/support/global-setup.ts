/**
 * Starts a throwaway Postgres 17, applies the auth stand-in, every migration
 * and the seed (twice, to prove it can be re-run), and hands the connection
 * string to the tests. Nothing outside the OS temp folder is touched.
 */
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const supabaseDir = join(here, '..', '..');

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('could not find a free port'));
        return;
      }
      server.close(() => resolve(address.port));
    });
  });
}

async function runFile(client: pg.Client, path: string): Promise<void> {
  const sql = await readFile(path, 'utf8');
  try {
    await client.query(sql);
  } catch (error) {
    const e = error as pg.DatabaseError;
    throw new Error(`${path}: ${e.message}${e.where ? `\n  where: ${e.where}` : ''}`, { cause: error });
  }
}

export default async function setup(): Promise<() => Promise<void>> {
  // Run against an already-migrated database instead, such as the local Supabase
  // stack after `pnpm db:reset`. The tests add rows; reset again afterwards.
  const existing = process.env.ROUTO_TEST_DATABASE_URL;
  if (existing) {
    const client = new pg.Client({ connectionString: existing });
    await client.connect();
    const { rows } = await client.query<{ ok: boolean }>(
      `select to_regclass('public.trips') is not null as ok`,
    );
    await client.end();
    if (!rows[0]?.ok) {
      throw new Error(`${existing} has no Routo schema; run \`pnpm db:reset\` first`);
    }
    return async () => {};
  }

  const dataDir = await mkdtemp(join(tmpdir(), 'routo-pg-'));
  const port = await freePort();
  const password = 'routo-test';

  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password,
    port,
    persistent: false,
    // UTF-8 like Supabase, whatever the computer's own code page (Windows defaults to WIN1252).
    initdbFlags: ['--encoding=UTF8', '--no-locale'],
    onLog: () => {},
  });

  await server.initialise();
  await server.start();
  await server.createDatabase('routo_test');

  const url = `postgresql://postgres:${password}@127.0.0.1:${port}/routo_test`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await runFile(client, join(here, 'auth-shim.sql'));

    const migrationsDir = join(supabaseDir, 'migrations');
    const migrations = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of migrations) {
      await runFile(client, join(migrationsDir, file));
    }

    await runFile(client, join(supabaseDir, 'seed.sql'));
    await runFile(client, join(supabaseDir, 'seed.sql'));
  } finally {
    await client.end();
  }

  process.env.ROUTO_TEST_DATABASE_URL = url;

  return async () => {
    await server.stop();
    await rm(dataDir, { recursive: true, force: true });
  };
}
