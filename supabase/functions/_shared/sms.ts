/**
 * The one place a text message leaves Routo (D38, D82). The send-sms Edge
 * Function answers two callers:
 *
 *   * Supabase Auth's Send SMS hook, with a sign-in code to send. The request
 *     is signed with the hook's secret (Standard Webhooks).
 *   * The database, asking it to deliver queued SOS texts ({"deliver":"queued"}).
 *     It sends only rows it claims from public.sms_messages, each once, so
 *     anyone calling it can at most make delivery happen sooner.
 *
 * The SMS provider is chosen by the SMS_PROVIDER secret. None is built yet:
 * MSG91 plugs in here before launch, and sign-in codes and SOS texts both
 * start going out through it. Until then, codes get the same refusal as the
 * database hook, and SOS texts are recorded as not sent, with the reason.
 *
 * Free of Deno, so Node tests run it.
 */

/** Sends one text. Throws SmsSendError when it did not go. */
export interface SmsSender {
  readonly name: string;
  send(toPhone: string, body: string): Promise<{ ref: string | null }>;
}

export class SmsSendError extends Error {
  constructor(
    message: string,
    /** True when trying again cannot help (a wrong number); false for an outage. */
    readonly permanent = false,
  ) {
    super(message);
  }
}

/** The part of a supabase-js client this uses: database functions, as the service role. */
export interface SmsDb {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface SmsDeps {
  db: SmsDb;
  /** Null when no provider is set up. */
  sender: SmsSender | null;
  /** The Send SMS hook's secret ("v1,whsec_..."), or null when the hook does not point here. */
  hookSecret: string | null;
  now?: () => Date;
}

/** The same words as public.send_sms_without_provider, so the apps show one message either way. */
export const NO_PROVIDER_FOR_CODES = 'No SMS provider is set up here, so no code can be sent. Use one of the test numbers.';
export const NO_PROVIDER_FOR_ALERTS = 'No SMS provider is set up, so the text was not sent.';

/**
 * Which provider to use, from the function's secrets. Only "none" exists
 * today; an unknown name is treated as none and says so in the log.
 */
export function smsSenderFrom(get: (name: string) => string | undefined, log: (line: string) => void = console.warn): SmsSender | null {
  const provider = (get('SMS_PROVIDER') ?? 'none').trim().toLowerCase();
  if (provider === '' || provider === 'none') return null;
  log(`SMS_PROVIDER "${provider}" is not built yet; no texts will be sent.`);
  return null;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/** What Supabase Auth expects back from a hook that could not do its job. */
function hookError(httpCode: number, message: string): Response {
  return reply(httpCode, { error: { http_code: httpCode, message } });
}

// ---------------------------------------------------------------------------
// Delivering queued texts
// ---------------------------------------------------------------------------

export interface DeliveryResult {
  sent: number;
  notSent: number;
  retrying: number;
  failed: number;
}

interface Claimed {
  id: string;
  to_phone: string;
  body: string;
  attempts: number;
}

async function rpc(db: SmsDb, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

export async function deliverQueued(deps: Pick<SmsDeps, 'db' | 'sender'>, limit = 20): Promise<DeliveryResult> {
  const claimed = ((await rpc(deps.db, 'sms_claim', { p_limit: limit })) ?? []) as Claimed[];
  const result: DeliveryResult = { sent: 0, notSent: 0, retrying: 0, failed: 0 };
  for (const text of claimed) {
    const report = (outcome: 'sent' | 'retry' | 'failed' | 'not_sent', ref: string | null, error: string | null) =>
      rpc(deps.db, 'sms_report', {
        p_id: text.id,
        p_outcome: outcome,
        p_provider: deps.sender?.name ?? null,
        p_provider_ref: ref,
        p_error: error,
      });

    if (deps.sender === null) {
      await report('not_sent', null, NO_PROVIDER_FOR_ALERTS);
      result.notSent += 1;
      continue;
    }
    try {
      const { ref } = await deps.sender.send(text.to_phone, text.body);
      await report('sent', ref, null);
      result.sent += 1;
    } catch (error) {
      const permanent = error instanceof SmsSendError && error.permanent;
      await report(permanent ? 'failed' : 'retry', null, (error as Error).message);
      if (permanent) result.failed += 1;
      else result.retrying += 1;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// The Send SMS hook (Standard Webhooks signature)
// ---------------------------------------------------------------------------

/** How old a signed hook request may be. */
const HOOK_TOLERANCE_SECONDS = 5 * 60;

function base64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The base64 signature of a hook request, as Supabase Auth makes it. */
export async function signHook(secret: string, id: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    base64ToBytes(secret.replace(/^v1,/, '').replace(/^whsec_/, '')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  return bytesToBase64(new Uint8Array(mac));
}

export async function verifyHook(secret: string, headers: Headers, body: string, now: Date): Promise<boolean> {
  const id = headers.get('webhook-id') ?? '';
  const timestamp = headers.get('webhook-timestamp') ?? '';
  const signatures = headers.get('webhook-signature') ?? '';
  if (id === '' || !/^\d+$/.test(timestamp) || signatures === '') return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > HOOK_TOLERANCE_SECONDS) return false;
  let expected: string;
  try {
    expected = await signHook(secret, id, timestamp, body);
  } catch {
    return false; // A secret that is not base64.
  }
  return signatures
    .split(' ')
    .map((s) => s.split(','))
    .some(([version, signature]) => version === 'v1' && signature !== undefined && sameText(signature, expected));
}

/** The words of a sign-in text. */
export function codeText(otp: string): string {
  return `${otp} is your Routo sign-in code. Do not share it with anyone.`;
}

async function answerHook(req: Request, raw: string, deps: SmsDeps): Promise<Response> {
  if (deps.hookSecret === null) return hookError(500, 'The SMS hook is not set up on this server.');
  if (!(await verifyHook(deps.hookSecret, req.headers, raw, (deps.now ?? (() => new Date()))()))) {
    return hookError(401, 'This request was not signed by Supabase Auth.');
  }
  let payload: { user?: { phone?: unknown }; sms?: { otp?: unknown } };
  try {
    payload = JSON.parse(raw) as typeof payload;
  } catch {
    return hookError(400, 'The request was not understood.');
  }
  const phone = typeof payload.user?.phone === 'string' ? payload.user.phone : '';
  const otp = typeof payload.sms?.otp === 'string' ? payload.sms.otp : '';
  if (phone === '' || !/^\d{4,8}$/.test(otp)) return hookError(400, 'The request was not understood.');

  if (deps.sender === null) return hookError(400, NO_PROVIDER_FOR_CODES);
  try {
    await deps.sender.send(phone, codeText(otp));
    return reply(200, {});
  } catch (error) {
    console.error('Sign-in code not sent:', (error as Error).message);
    return hookError(500, 'The code could not be sent. Try again in a minute.');
  }
}

// ---------------------------------------------------------------------------
// POST /functions/v1/send-sms
// ---------------------------------------------------------------------------

export async function handleSendSms(req: Request, deps: SmsDeps): Promise<Response> {
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  const raw = await req.text();
  if (req.headers.has('webhook-signature')) return answerHook(req, raw, deps);

  let body: { deliver?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return reply(400, { error: 'The request was not understood.' });
  }
  if (body.deliver !== 'queued') return reply(400, { error: 'The request was not understood.' });
  try {
    return reply(200, await deliverQueued(deps));
  } catch (error) {
    console.error(error);
    return reply(500, { error: 'The texts could not be delivered now; they will be tried again.' });
  }
}
