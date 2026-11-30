/**
 * Phone OTP sign-in on the local Supabase stack, the way the apps do it:
 * request a code, verify it, then ask my_account() who signed in.
 *
 * Locally no SMS is sent. The test numbers in [auth.sms.test_otp]
 * (supabase/config.toml) accept 123456, and every other number is refused by
 * the Send SMS hook, which is where a real provider (MSG91) plugs in later.
 *
 * Needs `pnpm db:start`. Run with `pnpm test:e2e`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountSchema, availableModes, toE164, toStoredPhone } from '../packages/shared/src/auth.ts';
import { authUsers, deleteAuthUser, localStack, myAccount } from './support/local-stack.ts';

const stack = localStack();
// The last test number, so the apps' manual testing on the first ones is not disturbed.
const TEST_NUMBER = '9999900005';
const TEST_OTP = '123456';
/** [auth.sms] max_frequency is 5 s; wait a little longer than that. */
const RESEND_WAIT_MS = 5_500;

async function existingUserId(): Promise<string | undefined> {
  return (await authUsers(stack)).find((u) => u.phone === toStoredPhone(TEST_NUMBER))?.id;
}

async function requestOtp(nationalNumber: string) {
  return fetch(`${stack.url}/auth/v1/otp`, {
    method: 'POST',
    headers: { apikey: stack.anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ phone: toE164(nationalNumber) }),
  });
}

async function verifyOtp(nationalNumber: string, token: string) {
  return fetch(`${stack.url}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: stack.anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ phone: toE164(nationalNumber), token, type: 'sms' }),
  });
}

// Start from a number nobody has signed up with, so this is a real first sign-up.
beforeAll(async () => {
  const id = await existingUserId();
  if (id) await deleteAuthUser(stack, id);
});

afterAll(async () => {
  const id = await existingUserId();
  if (id) await deleteAuthUser(stack, id);
});

describe('phone OTP sign-in on the local stack', () => {
  it('sends no SMS for a test number and accepts the request', async () => {
    const response = await requestOtp(TEST_NUMBER);
    expect(response.status).toBe(200);
  });

  it('refuses a wrong OTP and issues no session', async () => {
    const response = await verifyOtp(TEST_NUMBER, '000000');
    expect(response.ok).toBe(false);
    const body = (await response.json()) as { access_token?: string; error_code?: string };
    expect(body.access_token).toBeUndefined();
    expect(body.error_code).toBe('otp_expired');
  });

  it('signs in with the fixed OTP and the new user is a passenger', async () => {
    const response = await verifyOtp(TEST_NUMBER, TEST_OTP);
    expect(response.status).toBe(200);
    const session = (await response.json()) as { access_token: string; user: { phone: string } };
    expect(session.user.phone).toBe(toStoredPhone(TEST_NUMBER));

    const account = accountSchema.parse(await myAccount(stack, session.access_token));
    expect(account.phone).toBe(toStoredPhone(TEST_NUMBER));
    expect(account.roles).toEqual(['passenger']);
    expect(availableModes(account)).toEqual(['passenger']);
    expect(account.profile_complete).toBe(false);
  });

  it('signs the same person in again without creating a second account', async () => {
    // A new code can be requested once per max_frequency ([auth.sms], 5 s).
    expect((await requestOtp(TEST_NUMBER)).status).toBe(429);
    await new Promise((resolve) => setTimeout(resolve, RESEND_WAIT_MS));
    expect((await requestOtp(TEST_NUMBER)).status).toBe(200);
    expect((await verifyOtp(TEST_NUMBER, TEST_OTP)).status).toBe(200);
    const matches = (await authUsers(stack)).filter((u) => u.phone === toStoredPhone(TEST_NUMBER));
    expect(matches).toHaveLength(1);
  });

  it('refuses any other number, because no SMS provider is set up locally', async () => {
    const response = await requestOtp('9812345678');
    expect(response.status).toBe(400);
    const body = (await response.json()) as { msg: string };
    expect(body.msg).toMatch(/No SMS provider is set up here/);
  });
});
