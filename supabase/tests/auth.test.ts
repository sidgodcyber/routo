/**
 * Phase 2: who can have an account, and what the apps learn about it.
 * Staff sign-in with a password is tested against the real auth service in
 * e2e/staff-user.test.ts, and phone OTP sign-in in e2e/phone-otp.test.ts.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { ERR, as, closeDb, db, pgError, sql, user } from './support/db.ts';
import { createApprovedDriver, createUser } from './support/fixtures.ts';

afterAll(closeDb);

async function insertAuthUser(fields: { phone?: string; email?: string; app?: object; meta?: object }) {
  const [row] = await sql<{ id: string }>(
    `insert into auth.users (id, phone, email, raw_app_meta_data, raw_user_meta_data)
     values (gen_random_uuid(), $1, $2, $3, $4) returning id`,
    [fields.phone ?? null, fields.email ?? null, JSON.stringify(fields.app ?? {}), JSON.stringify(fields.meta ?? {})],
  );
  return row!.id;
}

const uniqueEmail = () => `staff-${crypto.randomUUID()}@routo.test`;

describe('who can have an account', () => {
  it('a phone sign-up becomes a passenger', async () => {
    const id = await insertAuthUser({ phone: `9197${Date.now().toString().slice(-8)}` });
    const roles = await sql<{ role: string }>('select role from public.user_roles where user_id = $1', [id]);
    expect(roles.map((r) => r.role)).toEqual(['passenger']);
  });

  it('an email sign-up without a phone number is refused', async () => {
    const err = await pgError(insertAuthUser({ email: uniqueEmail() }));
    expect(err.code).toBe(ERR.insufficientPrivilege);
    expect(err.message).toMatch(/Sign up with a phone number/);
  });

  it('a staff account made by server code gets a profile but no passenger role', async () => {
    const id = await insertAuthUser({
      email: uniqueEmail(),
      app: { provider: 'email', routo_staff: true },
      meta: { full_name: '  Ops Desk  ' },
    });
    const [profile] = await sql<{ full_name: string; phone: string | null }>(
      'select full_name, phone from public.profiles where id = $1',
      [id],
    );
    expect(profile).toEqual({ full_name: 'Ops Desk', phone: null });
    expect(await sql('select role from public.user_roles where user_id = $1', [id])).toEqual([]);
  });

  // What the Supabase Auth admin API does: insert the user, then write
  // app_metadata in a later statement of the same transaction.
  async function insertThenStamp(app: object | null) {
    const client = await db().connect();
    try {
      await client.query('begin');
      const { rows } = await client.query<{ id: string }>(
        `insert into auth.users (id, email, raw_app_meta_data)
         values (gen_random_uuid(), $1, '{"provider":"email"}') returning id`,
        [uniqueEmail()],
      );
      const id = rows[0]!.id;
      if (app !== null) {
        await client.query('update auth.users set raw_app_meta_data = raw_app_meta_data || $2 where id = $1', [
          id,
          JSON.stringify(app),
        ]);
      }
      await client.query('commit');
      return id;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  it('a staff account stamped after the insert, as the auth admin API does, is allowed', async () => {
    const id = await insertThenStamp({ routo_staff: true });
    expect(await sql('select 1 from public.profiles where id = $1', [id])).toHaveLength(1);
    expect(await sql('select role from public.user_roles where user_id = $1', [id])).toEqual([]);
  });

  it('an email user still without the stamp at commit is refused, and nothing is kept', async () => {
    const before = await sql<{ n: number }>('select count(*)::int as n from auth.users');
    const err = await pgError(insertThenStamp(null));
    expect(err.code).toBe(ERR.insufficientPrivilege);
    expect(await sql<{ n: number }>('select count(*)::int as n from auth.users')).toEqual(before);
  });

  it('a staff flag sent as user metadata does not count', async () => {
    const err = await pgError(insertAuthUser({ email: uniqueEmail(), meta: { routo_staff: true } }));
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('a confirmed phone change reaches the profile', async () => {
    const id = await createUser();
    const newPhone = `9196${Date.now().toString().slice(-8)}`;
    await sql('update auth.users set phone = $2 where id = $1', [id, newPhone]);
    const [profile] = await sql<{ phone: string }>('select phone from public.profiles where id = $1', [id]);
    expect(profile!.phone).toBe(newPhone);
  });
});

describe('my_account()', () => {
  it('returns the signed-in passenger, with roles and no KYC', async () => {
    const id = await createUser('Riya Sharma');
    const account = await as(user(id), async (c) => (await c.query('select public.my_account() as a')).rows[0].a);
    expect(account).toMatchObject({
      user_id: id,
      full_name: 'Riya Sharma',
      profile_complete: true,
      roles: ['passenger'],
      driver_kyc_status: null,
    });
  });

  it('shows the driver role and KYC status for a driver', async () => {
    const id = await createApprovedDriver('Amit Singh');
    const account = await as(user(id), async (c) => (await c.query('select public.my_account() as a')).rows[0].a);
    expect(account.roles).toEqual(['passenger', 'driver']);
    expect(account.driver_kyc_status).toBe('approved');
  });

  it('reports an incomplete profile until a name is set', async () => {
    const id = await insertAuthUser({ phone: `9195${Date.now().toString().slice(-8)}` });
    const account = await as(user(id), async (c) => (await c.query('select public.my_account() as a')).rows[0].a);
    expect(account.profile_complete).toBe(false);
  });

  it('cannot be called without signing in', async () => {
    const err = await pgError(as({ role: 'anon' }, (c) => c.query('select public.my_account()')));
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });
});

describe('profile rules', () => {
  it('accepts a complete Indian emergency contact', async () => {
    const id = await createUser();
    await as(user(id), (c) =>
      c.query(
        `update public.profiles set emergency_contact_name = 'Meena Sharma', emergency_contact_phone = '919812345678' where id = $1`,
        [id],
      ),
    );
  });

  it('refuses a malformed emergency number, half a contact, or the user\'s own number', async () => {
    const id = await createUser();
    const [{ phone }] = (await sql<{ phone: string }>('select phone from public.profiles where id = $1', [id])) as [
      { phone: string },
    ];
    const cases: [string, string | null, string | null][] = [
      ['profiles_emergency_phone_format', 'Meena', '12345'],
      ['profiles_emergency_contact_complete', 'Meena', null],
      ['profiles_emergency_not_self', 'Meena', phone],
    ];
    for (const [constraint, name, number] of cases) {
      const err = await pgError(
        as(user(id), (c) =>
          c.query('update public.profiles set emergency_contact_name = $2, emergency_contact_phone = $3 where id = $1', [
            id,
            name,
            number,
          ]),
        ),
      );
      expect(err.constraint, constraint).toBe(constraint);
    }
  });
});
