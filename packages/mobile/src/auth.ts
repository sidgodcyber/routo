/**
 * The sign-in and profile calls both apps make. Plain functions over a
 * supabase-js client, with no React Native, so the end-to-end tests run this
 * exact code against the local stack (e2e/mobile-auth.test.ts).
 */
import { BRAND, type Account,
  type Database,
  type ProfileForm,
  accountSchema,
  profileFormToRow,
  toE164, } from '@routo/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

export type RoutoClient = SupabaseClient<Database>;

/** Sends the OTP. Test numbers get no SMS locally; their code is 123456. */
export async function requestOtp(client: RoutoClient, nationalNumber: string): Promise<void> {
  const { error } = await client.auth.signInWithOtp({ phone: toE164(nationalNumber) });
  if (error) throw error;
}

/** Checks the OTP and starts the session. */
export async function verifyOtp(client: RoutoClient, nationalNumber: string, code: string): Promise<void> {
  const { error } = await client.auth.verifyOtp({ phone: toE164(nationalNumber), token: code, type: 'sms' });
  if (error) throw error;
}

/** Who is signed in, their roles and whether their profile is complete. */
export async function fetchAccount(client: RoutoClient): Promise<Account> {
  const { data, error } = await client.rpc('my_account');
  if (error) throw error;
  if (data === null) throw new Error('my_account() returned nothing: the session is not signed in');
  return accountSchema.parse(data);
}

export async function saveProfile(client: RoutoClient, userId: string, form: ProfileForm): Promise<void> {
  const { error } = await client.from('profiles').update(profileFormToRow(form)).eq('id', userId);
  if (error) throw error;
}

export async function signOut(client: RoutoClient): Promise<void> {
  // Local scope: signs out this app on this phone, not the person's other devices or apps.
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

type ErrorLike = { name?: unknown; code?: unknown; status?: unknown; message?: unknown };

const NETWORK = /network request failed|failed to fetch|fetch failed|networkerror|load failed/i;

/**
 * Something a person can act on, for any error the calls above throw. Never
 * shows raw server text, except the SMS hook's own message, which is written
 * for people.
 */
export function friendlyError(error: unknown, { serverIsLocal = false }: { serverIsLocal?: boolean } = {}): string {
  const e = (typeof error === 'object' && error !== null ? error : {}) as ErrorLike;
  const code = typeof e.code === 'string' ? e.code : undefined;
  const message = typeof e.message === 'string' ? e.message : '';

  if (e.name === 'AuthRetryableFetchError' || NETWORK.test(message)) {
    return serverIsLocal
      ? `Cannot reach ${BRAND.name}. On a phone, the Supabase address in .env must be your computer's network address, not 127.0.0.1.`
      : `Cannot reach ${BRAND.name}. Check your internet connection and try again.`;
  }
  if (code === 'otp_expired') return 'That code is wrong or has expired. Check it, or ask for a new one.';
  if (code === 'over_sms_send_rate_limit' || e.status === 429) return 'Please wait a few seconds before asking for another code.';
  if (code === 'phone_provider_disabled') return 'Phone sign-in is switched off on this server.';
  if (/No SMS provider is set up here/.test(message)) return message;
  // Raised by the database with SQLSTATE RT001: written for people (create_trip, KYC rules).
  if (code === 'RT001' && message !== '') return message;
  if (e.status === 413 || /exceeded the maximum allowed size/i.test(message)) return 'That file is too large. Use a photo or PDF under 10 MB.';
  if (/mime type .* is not supported/i.test(message)) return 'Upload a photo (JPEG or PNG) or a PDF.';
  if (code === '23505' && /vehicles_registration_number_key/.test(message)) {
    return `A vehicle with this registration number is already on ${BRAND.name}. Contact ${BRAND.name} if it is yours.`;
  }
  if (code === '42501') return 'You are not allowed to do that.';
  if (code === '23514') return 'Some of those details were not accepted. Check them and try again.';
  return 'Something went wrong. Please try again.';
}
