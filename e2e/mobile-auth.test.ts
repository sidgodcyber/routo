/**
 * The exact sign-in and profile code both apps run (packages/mobile), against
 * the local stack: OTP sign-in, reading the account, completing the profile,
 * which screen each app then shows, and signing out. The session is kept in the
 * chunked secure-storage adapter, here over memory instead of the phone's
 * Keystore.
 *
 * Needs `pnpm db:start`. Run with `pnpm test:e2e`.
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type RoutoClient,
  fetchAccount,
  friendlyError,
  requestOtp,
  saveProfile,
  signOut,
  verifyOtp,
} from '../packages/mobile/src/auth.ts';
import { type SecureKeyValueStore, createChunkedSecureStorage } from '../packages/mobile/src/secure-storage.ts';
import { partnerStep, signInStep } from '../packages/shared/src/app-gate.ts';
import type { Database } from '../packages/shared/src/database.types.ts';
import { toStoredPhone } from '../packages/shared/src/auth.ts';
import { authUsers, deleteAuthUser, localStack } from './support/local-stack.ts';

const stack = localStack();
// phone-otp.test.ts uses 00005; this file uses 00004.
const TEST_NUMBER = '9999900004';

const stored = new Map<string, string>();
const memory: SecureKeyValueStore = {
  getItemAsync: async (k) => stored.get(k) ?? null,
  setItemAsync: async (k, v) => void stored.set(k, v),
  deleteItemAsync: async (k) => void stored.delete(k),
};

/** Configured like packages/mobile's createRoutoClient, minus the phone-only parts. */
const client: RoutoClient = createClient<Database>(stack.url, stack.anonKey, {
  auth: { storage: createChunkedSecureStorage(memory), persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
});

async function removeTestUser() {
  const user = (await authUsers(stack)).find((u) => u.phone === toStoredPhone(TEST_NUMBER));
  if (user) await deleteAuthUser(stack, user.id);
}

beforeAll(removeTestUser);
afterAll(removeTestUser);

describe('packages/mobile sign-in on the local stack', () => {
  it('turns a wrong code into a message a person can act on', async () => {
    await requestOtp(client, TEST_NUMBER);
    const error = await verifyOtp(client, TEST_NUMBER, '000000').catch((e: unknown) => e);
    expect(friendlyError(error)).toBe('That code is wrong or has expired. Check it, or ask for a new one.');
  });

  it('signs in with 123456 and keeps the session in chunked secure storage', async () => {
    await verifyOtp(client, TEST_NUMBER, '123456');
    const { data } = await client.auth.getSession();
    expect(data.session?.user.phone).toBe(toStoredPhone(TEST_NUMBER));
    expect([...stored.keys()].some((k) => k.endsWith('.count'))).toBe(true);
    for (const value of stored.values()) expect(value.length).toBeLessThanOrEqual(1800);
  });

  it('a new account must complete its profile, in either app', async () => {
    const account = await fetchAccount(client);
    expect(account).toMatchObject({ roles: ['passenger'], profile_complete: false, full_name: null });
    const session = { status: 'signed-in' as const, account };
    expect(signInStep(session)).toBe('complete-profile');
    expect(partnerStep(session)).toBe('complete-profile');
  });

  it('saves the profile; Routo opens, Routo Partner shows onboarding', async () => {
    const { data } = await client.auth.getSession();
    await saveProfile(client, data.session!.user.id, {
      fullName: 'Asha Bisht',
      gender: 'female',
      emergencyContactName: 'Ravi Bisht',
      emergencyContactPhone: '9876543210',
    });
    const account = await fetchAccount(client);
    expect(account).toMatchObject({
      full_name: 'Asha Bisht',
      gender: 'female',
      emergency_contact_name: 'Ravi Bisht',
      emergency_contact_phone: '919876543210',
      profile_complete: true,
    });
    const session = { status: 'signed-in' as const, account };
    expect(signInStep(session)).toBe('ready');
    expect(partnerStep(session)).toBe('onboarding');
  });

  it('a profile the database refuses gets a readable message', async () => {
    const { data } = await client.auth.getSession();
    // Not reachable through the form (it checks this too); proves the database has the last word.
    const error = await saveProfile(client, data.session!.user.id, {
      fullName: 'Asha Bisht',
      gender: 'female',
      emergencyContactName: 'Asha Bisht',
      emergencyContactPhone: TEST_NUMBER,
    }).catch((e: unknown) => e);
    expect(friendlyError(error)).toMatch(/not accepted/);
  });

  it('signs out and forgets the session on this phone', async () => {
    await signOut(client);
    const { data } = await client.auth.getSession();
    expect(data.session).toBeNull();
    expect(stored.size).toBe(0);
  });
});
