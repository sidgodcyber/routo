import { describe, expect, it } from 'vitest';
import {
  NO_PROVIDER_FOR_ALERTS,
  NO_PROVIDER_FOR_CODES,
  type SmsDb,
  type SmsSender,
  SmsSendError,
  codeText,
  handleSendSms,
  signHook,
  smsSenderFrom,
} from './sms.ts';

interface Row {
  id: string;
  to_phone: string;
  body: string;
  attempts: number;
}

/** sms_claim and sms_report, as the database answers them. */
function fakeDb(rows: Row[]) {
  const reports: { id: string; outcome: string; provider: unknown; ref: unknown; error: unknown }[] = [];
  const db: SmsDb = {
    rpc: async (fn, args) => {
      if (fn === 'sms_claim') return { data: rows.splice(0, Number(args.p_limit)), error: null };
      if (fn === 'sms_report') {
        reports.push({ id: String(args.p_id), outcome: String(args.p_outcome), provider: args.p_provider, ref: args.p_provider_ref, error: args.p_error });
        return { data: null, error: null };
      }
      return { data: null, error: { message: `unknown ${fn}` } };
    },
  };
  return { db, reports };
}

function fakeSender(behaviour: (to: string) => 'ok' | 'outage' | 'wrong-number' = () => 'ok') {
  const sent: { to: string; body: string }[] = [];
  const sender: SmsSender = {
    name: 'fake',
    async send(to, body) {
      const result = behaviour(to);
      if (result === 'outage') throw new SmsSendError('Provider down');
      if (result === 'wrong-number') throw new SmsSendError('Not a mobile number', true);
      sent.push({ to, body });
      return { ref: `ref-${sent.length}` };
    },
  };
  return { sender, sent };
}

const row = (id: string, to = '919999900009'): Row => ({ id, to_phone: to, body: `SOS ${id}`, attempts: 1 });

const deliver = () => new Request('http://localhost/functions/v1/send-sms', { method: 'POST', body: JSON.stringify({ deliver: 'queued' }) });

describe('delivering queued SOS texts (D82)', () => {
  it('records every text as not sent, with the reason, while no provider is set up', async () => {
    const { db, reports } = fakeDb([row('a'), row('b')]);
    const response = await handleSendSms(deliver(), { db, sender: null, hookSecret: null });
    expect(await response.json()).toEqual({ sent: 0, notSent: 2, retrying: 0, failed: 0 });
    expect(reports.map((r) => [r.id, r.outcome, r.error])).toEqual([
      ['a', 'not_sent', NO_PROVIDER_FOR_ALERTS],
      ['b', 'not_sent', NO_PROVIDER_FOR_ALERTS],
    ]);
  });

  it('sends through the provider and records its reference', async () => {
    const { db, reports } = fakeDb([row('a')]);
    const { sender, sent } = fakeSender();
    const response = await handleSendSms(deliver(), { db, sender, hookSecret: null });
    expect(await response.json()).toMatchObject({ sent: 1 });
    expect(sent).toEqual([{ to: '919999900009', body: 'SOS a' }]);
    expect(reports[0]).toMatchObject({ outcome: 'sent', provider: 'fake', ref: 'ref-1', error: null });
  });

  it('tries an outage again later, and gives up at once on a wrong number', async () => {
    const { db, reports } = fakeDb([row('a', '919999900001'), row('b', '919999900002')]);
    const { sender } = fakeSender((to) => (to.endsWith('1') ? 'outage' : 'wrong-number'));
    const response = await handleSendSms(deliver(), { db, sender, hookSecret: null });
    expect(await response.json()).toEqual({ sent: 0, notSent: 0, retrying: 1, failed: 1 });
    expect(reports.map((r) => r.outcome)).toEqual(['retry', 'failed']);
  });

  it('refuses anything but a delivery request or a signed hook', async () => {
    const { db } = fakeDb([]);
    const post = (body: string) => handleSendSms(new Request('http://localhost/', { method: 'POST', body }), { db, sender: null, hookSecret: null });
    expect((await post('{"to":"919999900009","body":"hello"}')).status).toBe(400);
    expect((await post('not json')).status).toBe(400);
    expect((await handleSendSms(new Request('http://localhost/'), { db, sender: null, hookSecret: null })).status).toBe(405);
  });
});

describe('the Send SMS hook for sign-in codes (D38)', () => {
  // A made-up secret in Supabase's format; not a credential.
  const secret = `v1,whsec_${btoa('a test secret that is long enough!')}`;
  const now = new Date('2026-12-02T10:00:00Z');
  const payload = JSON.stringify({ user: { phone: '919876543210' }, sms: { otp: '482913' } });

  async function hookRequest(body = payload, { at = now, key = secret } = {}) {
    const id = 'msg_1';
    const timestamp = String(Math.floor(at.getTime() / 1000));
    const signature = await signHook(key, id, timestamp, body);
    return new Request('http://localhost/functions/v1/send-sms', {
      method: 'POST',
      headers: { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}` },
      body,
    });
  }

  it('sends the code when the request is signed with the hook secret', async () => {
    const { db } = fakeDb([]);
    const { sender, sent } = fakeSender();
    const response = await handleSendSms(await hookRequest(), { db, sender, hookSecret: secret, now: () => now });
    expect(response.status).toBe(200);
    expect(sent).toEqual([{ to: '919876543210', body: codeText('482913') }]);
  });

  it('answers like the database hook while no provider is set up', async () => {
    const { db } = fakeDb([]);
    const response = await handleSendSms(await hookRequest(), { db, sender: null, hookSecret: secret, now: () => now });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { http_code: 400, message: NO_PROVIDER_FOR_CODES } });
  });

  it('refuses a wrong signature, an old request, or a changed body', async () => {
    const { db } = fakeDb([]);
    const { sender, sent } = fakeSender();
    const deps = { db, sender, hookSecret: secret, now: () => now };
    const otherKey = `v1,whsec_${btoa('somebody else entirely, not Supabase')}`;
    expect((await handleSendSms(await hookRequest(payload, { key: otherKey }), deps)).status).toBe(401);
    expect((await handleSendSms(await hookRequest(payload, { at: new Date(now.getTime() - 10 * 60_000) }), deps)).status).toBe(401);

    const signed = await hookRequest();
    const tampered = new Request(signed.url, { method: 'POST', headers: signed.headers, body: payload.replace('482913', '000000') });
    expect((await handleSendSms(tampered, deps)).status).toBe(401);
    expect(sent).toEqual([]);
  });

  it('says the hook is not set up when its secret is missing', async () => {
    const { db } = fakeDb([]);
    const response = await handleSendSms(await hookRequest(), { db, sender: null, hookSecret: null });
    expect(response.status).toBe(500);
  });
});

describe('choosing the provider', () => {
  it('uses none when SMS_PROVIDER is empty, none, or a provider not built yet', () => {
    const logged: string[] = [];
    expect(smsSenderFrom(() => undefined)).toBeNull();
    expect(smsSenderFrom(() => 'none')).toBeNull();
    expect(smsSenderFrom(() => 'msg91', (line) => logged.push(line))).toBeNull();
    expect(logged).toEqual(['SMS_PROVIDER "msg91" is not built yet; no texts will be sent.']);
  });
});
