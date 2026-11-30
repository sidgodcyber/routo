// Runs the database tests against the local Supabase stack instead of a
// throwaway Postgres, to prove the migrations behave the same on the real thing.
//
//   pnpm db:reset && pnpm test:db:supabase && pnpm db:reset
//
// The tests insert users, trips and bookings, so reset the database afterwards.
import { spawnSync } from 'node:child_process';

const url = process.env.ROUTO_TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

const result = spawnSync('pnpm', ['exec', 'vitest', 'run', '--config', 'supabase/tests/vitest.config.ts'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, ROUTO_TEST_DATABASE_URL: url },
});

console.log('\nThe tests left rows in the local database. Run `pnpm db:reset` to clear them.');
process.exit(result.status ?? 1);
