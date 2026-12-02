import { describe, expect, it } from 'vitest';
import { BRAND } from '@routo/shared';
import { friendlyError } from './auth.ts';
import { isLoopback, readSupabaseConfig } from './config.ts';

describe('friendlyError', () => {
  it.each<[string, unknown, RegExp]>([
    ['a wrong or expired code', { code: 'otp_expired', status: 403 }, /wrong or has expired/],
    ['asking for codes too fast', { code: 'over_sms_send_rate_limit', status: 429 }, /wait a few seconds/],
    ['any 429', { status: 429 }, /wait a few seconds/],
    ['phone sign-in switched off', { code: 'phone_provider_disabled' }, /switched off/],
    ['a profile the database refuses', { code: '23514', message: 'violates check constraint' }, /not accepted/],
    ['no network', { name: 'AuthRetryableFetchError', message: 'Network request failed' }, /internet connection/],
    ['fetch failing', new TypeError('fetch failed'), /internet connection/],
    ['anything else', new Error('relation "x" does not exist'), /^Something went wrong/],
    ['not an error at all', 'boom', /^Something went wrong/],
  ])('%s', (_, error, expected) => {
    expect(friendlyError(error)).toMatch(expected);
  });

  it('passes on the SMS hook message, which is written for people', () => {
    const message = 'No SMS provider is set up here, so no code can be sent. Use one of the test numbers.';
    expect(friendlyError({ code: 'unknown', status: 400, message })).toBe(message);
  });

  it('never shows raw server text', () => {
    expect(friendlyError(new Error('duplicate key value violates unique constraint "profiles_pkey"'))).not.toMatch(/constraint/);
  });

  it('explains a loopback address when the server is local', () => {
    expect(friendlyError(new TypeError('Network request failed'), { serverIsLocal: true })).toMatch(/not 127\.0\.0\.1/);
  });
});

describe('readSupabaseConfig', () => {
  const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.local';

  it('accepts a URL and key, without a trailing slash', () => {
    expect(readSupabaseConfig({ supabaseUrl: 'http://192.168.1.20:54321/', supabaseAnonKey: key })).toEqual({
      ok: true,
      config: { url: 'http://192.168.1.20:54321', anonKey: key },
    });
  });

  it('names what is missing and where to set it', () => {
    const result = readSupabaseConfig({ supabaseUrl: '', supabaseAnonKey: '' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problem).toMatch(/EXPO_PUBLIC_SUPABASE_URL/);
    expect(result.problem).toMatch(/EXPO_PUBLIC_SUPABASE_ANON_KEY/);
    expect(result.problem).toMatch(/\.env at the repo root/);
  });

  it('copes with no extra at all', () => {
    expect(readSupabaseConfig(undefined).ok).toBe(false);
  });

  it('refuses addresses that are not web addresses', () => {
    expect(readSupabaseConfig({ supabaseUrl: 'ftp://x', supabaseAnonKey: key }).ok).toBe(false);
  });
});

describe('isLoopback', () => {
  it.each([
    ['http://127.0.0.1:54321', true],
    ['http://localhost:54321', true],
    ['http://10.0.2.2:54321', false],
    ['https://abcdefghijklmnopqrst.supabase.co', false],
  ])('%s: %s', (url, expected) => {
    expect(isLoopback(url)).toBe(expected);
  });
});

describe('friendlyError for KYC and trips', () => {
  it('shows messages the database wrote for people (SQLSTATE RT001) as they are', () => {
    const error = { code: 'RT001', message: 'This vehicle is not approved yet.' };
    expect(friendlyError(error)).toBe('This vehicle is not approved yet.');
  });

  it('never shows other database text', () => {
    const error = { code: '23514', message: 'new row for relation "trips" violates check constraint "trips_price_matches_mode"' };
    expect(friendlyError(error)).toBe('Some of those details were not accepted. Check them and try again.');
  });

  it('explains files Storage refused', () => {
    expect(friendlyError({ status: 413, message: 'Payload too large' })).toBe('That file is too large. Use a photo or PDF under 10 MB.');
    expect(friendlyError({ message: 'The object exceeded the maximum allowed size' })).toBe(
      'That file is too large. Use a photo or PDF under 10 MB.',
    );
    expect(friendlyError({ message: 'mime type image/gif is not supported' })).toBe('Upload a photo (JPEG or PNG) or a PDF.');
  });

  it('explains a registration number that is already on Routo', () => {
    const error = { code: '23505', message: 'duplicate key value violates unique constraint "vehicles_registration_number_key"' };
    expect(friendlyError(error)).toBe(
      `A vehicle with this registration number is already on ${BRAND.name}. Contact ${BRAND.name} if it is yours.`,
    );
  });
});
