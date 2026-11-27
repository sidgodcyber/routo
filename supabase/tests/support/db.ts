import pg from 'pg';

// Postgres returns bigint (int8) as a string by default; every count we read fits a JS number.
pg.types.setTypeParser(20, (value) => Number(value));

let pool: pg.Pool | undefined;

export function db(): pg.Pool {
  if (pool === undefined) {
    const url = process.env.ROUTO_TEST_DATABASE_URL;
    if (!url) {
      throw new Error('ROUTO_TEST_DATABASE_URL is not set; run the tests with `pnpm test:db`');
    }
    // Large enough for the race tests, which hold several transactions open at once.
    pool = new pg.Pool({ connectionString: url, max: 30 });
  }
  return pool;
}

export async function closeDb(): Promise<void> {
  if (pool !== undefined) {
    await pool.end();
    pool = undefined;
  }
}

/** Run as the database owner (like the service role and server functions). Commits. */
export async function sql<Row extends pg.QueryResultRow = Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<Row[]> {
  const result = await db().query<Row>(text, values);
  return result.rows;
}

export type Actor = { role: 'anon' } | { role: 'authenticated'; userId: string };

export const anon: Actor = { role: 'anon' };
export const user = (userId: string): Actor => ({ role: 'authenticated', userId });

/**
 * Run `fn` exactly as an app client would reach the database through the
 * Supabase API: as the `anon` or `authenticated` role with a JWT `sub`, under
 * row level security. Rolled back afterwards unless `commit` is true.
 */
export async function as<T>(
  actor: Actor,
  fn: (client: pg.PoolClient) => Promise<T>,
  { commit = false }: { commit?: boolean } = {},
): Promise<T> {
  const client = await db().connect();
  try {
    await client.query('begin');
    const claims = actor.role === 'anon' ? { role: 'anon' } : { role: 'authenticated', sub: actor.userId };
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await client.query(`set local role ${actor.role}`);
    const result = await fn(client);
    await client.query(commit ? 'commit' : 'rollback');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** The Postgres error a promise rejected with, or a failure if it did not reject. */
export async function pgError(promise: Promise<unknown>): Promise<pg.DatabaseError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error && 'code' in error) {
      return error as pg.DatabaseError;
    }
    throw error;
  }
  throw new Error('expected the database to refuse this, but it succeeded');
}

export const ERR = {
  checkViolation: '23514',
  uniqueViolation: '23505',
  foreignKeyViolation: '23503',
  insufficientPrivilege: '42501',
  restrictViolation: '23001',
} as const;
