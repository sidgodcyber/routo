/**
 * The dashboard's Phase 7 rules that need no server: settings in the units
 * staff type, on-call contacts, complaint deadlines, hub pins, money typed in
 * rupees, how SOS texts are described, and what the overview puts first.
 */
import { DEFAULT_PLATFORM_SETTINGS, platformSettingsToRow } from '@routo/shared';
import { describe, expect, it } from 'vitest';
import { deadline } from './complaints.ts';
import { parseRupees } from './format.ts';
import { duration, parsePin, referenceFare } from './network.ts';
import { type Overview, attentionList } from './overview.ts';
import { SETTING_GROUPS, contactsFromForm, describeChange, settingsFromForm, showValue, toFormValue } from './settings.ts';
import { describeText } from './sos.ts';

const FIELDS = SETTING_GROUPS.flatMap((g) => g.fields);

function form(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

/** The settings form as the page fills it, with some values changed. */
function settingsForm(changes: Record<string, string> = {}): FormData {
  const values = Object.fromEntries(FIELDS.map((f) => [f.key, toFormValue(f, DEFAULT_PLATFORM_SETTINGS[f.key])]));
  return form({ ...values, ...changes });
}

describe('settings in the units staff type (D88)', () => {
  it('covers every setting the database has, once', () => {
    expect(FIELDS.map((f) => f.key).sort()).toEqual(Object.keys(DEFAULT_PLATFORM_SETTINGS).sort());
  });

  it('reads back the defaults unchanged', () => {
    expect(settingsFromForm(settingsForm())).toEqual({ ok: true, settings: DEFAULT_PLATFORM_SETTINGS });
  });

  it('turns per cent into basis points and rupees into paise', () => {
    const parsed = settingsFromForm(settingsForm({ commissionBps: '12.5', cancellationFeeCapPaise: '150.50', refundAfterBookingClose: 'yes' }));
    expect(parsed).toMatchObject({ ok: true, settings: { commissionBps: 1250, cancellationFeeCapPaise: 15050, refundAfterBookingClose: true } });
  });

  it('refuses commission above 20% (rule 9), and anything that is not a number', () => {
    expect(settingsFromForm(settingsForm({ commissionBps: '20.01' }))).toEqual({ ok: false, error: 'Commission must be between 0 and 20%.' });
    expect(settingsFromForm(settingsForm({ seatHoldMinutes: '8.5' }))).toEqual({ ok: false, error: 'Seat hold: give a whole number.' });
    expect(settingsFromForm(settingsForm({ sosBackupAfterMinutes: 'two' }))).toEqual({ ok: false, error: 'Text the SOS backup after: give a number.' });
  });

  it('describes a change in words, leaving out columns staff do not set', () => {
    const before = { ...platformSettingsToRow(DEFAULT_PLATFORM_SETTINGS), updated_at: '2026-12-01T00:00:00Z' };
    const after = { ...before, commission_bps: 1500, cancellation_fee_cap_paise: 5000, updated_at: '2026-12-02T00:00:00Z' };
    expect(describeChange(before, after)).toEqual([
      { label: 'Commission', from: '12%', to: '15%' },
      { label: 'Fee at most', from: '₹100', to: '₹50' },
    ]);
    const commission = FIELDS.find((f) => f.key === 'commissionBps')!;
    expect(showValue(commission, 1250)).toBe('12.5%');
  });
});

describe('the on-call contacts (D82)', () => {
  it('stores numbers as the database does, from however they are typed', () => {
    expect(contactsFromForm(form({ oncallName: 'Neha', oncallPhone: '+91 98765 43210', backupName: 'Vikram', backupPhone: '09876543211' }))).toEqual({
      ok: true,
      oncall: { name: 'Neha', phone: '919876543210' },
      backup: { name: 'Vikram', phone: '919876543211' },
    });
  });

  it('allows clearing both, but not a backup without an on-call number, or the same number twice', () => {
    expect(contactsFromForm(form({}))).toMatchObject({ ok: true, oncall: { phone: null }, backup: { phone: null } });
    expect(contactsFromForm(form({ backupName: 'Vikram', backupPhone: '9876543211' }))).toEqual({
      ok: false,
      error: 'Set the on-call number first; the backup is texted only after it.',
    });
    expect(contactsFromForm(form({ oncallName: 'Neha', oncallPhone: '9876543210', backupName: 'Vikram', backupPhone: '+919876543210' }))).toEqual({
      ok: false,
      error: 'The backup must be a different number.',
    });
    expect(contactsFromForm(form({ oncallName: 'Neha', oncallPhone: '12345' }))).toMatchObject({ ok: false });
    expect(contactsFromForm(form({ oncallPhone: '9876543210' }))).toMatchObject({ ok: false });
  });
});

describe('complaint deadlines (D24)', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  it.each([
    ['2026-12-04T10:00:00Z', { text: 'Due in 2 days', late: false, soon: false }],
    ['2026-12-02T15:00:00Z', { text: 'Due in 5 h', late: false, soon: true }],
    ['2026-12-02T10:30:00Z', { text: 'Due in 30 min', late: false, soon: true }],
    ['2026-12-02T07:00:00Z', { text: '3 h late', late: true, soon: false }],
  ])('%s reads as %o', (respondBy, expected) => {
    expect(deadline(respondBy, now)).toEqual(expected);
  });
});

describe('hubs and routes (D85)', () => {
  it('reads a pin copied from a map, only inside India', () => {
    expect(parsePin('29.2183, 79.5130')).toEqual({ lat: 29.2183, lng: 79.513 });
    expect(parsePin('29.2183 79.5130')).toEqual({ lat: 29.2183, lng: 79.513 });
    expect(parsePin('51.5, -0.12')).toBeNull();
    expect(parsePin('Haldwani')).toBeNull();
  });

  it('writes times and the reference fare for people', () => {
    expect([duration(45), duration(60), duration(390)]).toEqual(['45 min', '1 h', '6 h 30 min']);
    expect(referenceFare(null)).toBe('No reference fare, so no return deals here yet');
    expect(referenceFare(70_000)).toBe('Reference fare ₹700');
  });
});

describe('money typed in rupees', () => {
  it.each([
    ['150', 15_000],
    ['150.5', 15_050],
    ['₹1,200.00', 120_000],
    [' 99.99 ', 9_999],
  ])('%s is %i paise', (text, paise) => {
    expect(parseRupees(text)).toBe(paise);
  });

  it.each(['', 'abc', '1.234', '-5', '12345678'])('refuses %j', (text) => {
    expect(parseRupees(text)).toBeNull();
  });
});

describe('SOS texts on the SOS page (D82)', () => {
  const time = () => '14:05';
  const base = { toName: 'Neha', error: null, createdAt: '2026-12-02T08:35:00Z', sentAt: null };
  it('says who was texted, and why not when it did not go', () => {
    expect(describeText({ ...base, purpose: 'sos_oncall', status: 'sent', sentAt: '2026-12-02T08:35:10Z' }, time)).toEqual({ text: 'On-call Neha texted 14:05', ok: true });
    expect(describeText({ ...base, purpose: 'sos_backup', status: 'queued' }, time)).toEqual({ text: 'Backup Neha: text on its way', ok: true });
    expect(describeText({ ...base, purpose: 'sos_oncall', status: 'not_sent', toName: null, error: 'No on-call number is set.' }, time)).toEqual({
      text: 'On-call not texted: No on-call number is set.',
      ok: false,
    });
  });
});

describe('the overview (D83)', () => {
  const quiet: Overview = {
    sos_open: 0,
    sos_oldest_open_at: null,
    sos_acknowledged: 0,
    texts_not_delivered: 0,
    oncall_set: true,
    backup_set: true,
    complaints_open: 0,
    complaints_overdue: 0,
    complaints_due_soon: 0,
    complaints_unassigned: 0,
    kyc_drivers: 0,
    kyc_vehicles: 0,
    kyc_oldest_at: null,
    refunds_to_send: 0,
    refunds_to_send_paise: 0,
    payouts_to_send: 0,
    payouts_to_send_paise: 0,
    payout_week_prepared: true,
    trips_today: {},
    seats_today: 0,
    running_now: 0,
  };

  it('keeps every list, with a zero, when nothing is waiting', () => {
    const items = attentionList(quiet, () => '');
    expect(items.map((i) => [i.key, i.count, i.tone])).toEqual([
      ['sos', 0, 'none'],
      ['complaints', 0, 'none'],
      ['refunds', 0, 'none'],
      ['payouts', 0, 'none'],
      ['kyc', 0, 'none'],
      ['texts', 0, 'none'],
    ]);
  });

  it('puts an open SOS first, in red, with how long it has waited', () => {
    const items = attentionList({ ...quiet, sos_open: 1, sos_oldest_open_at: '2026-12-02T10:00:00Z', complaints_open: 2, complaints_due_soon: 1 }, () => '4 min');
    expect(items[0]).toMatchObject({ key: 'sos', count: 1, tone: 'neg', detail: 'Nobody has picked up the oldest for 4 min.' });
    expect(items[1]).toMatchObject({ key: 'complaints', count: 0, tone: 'warn' });
  });

  it("asks for last week's payouts to be sent, with the total (D99)", () => {
    const waiting = attentionList({ ...quiet, payouts_to_send: 3, payouts_to_send_paise: 1_234_500 }, () => '');
    expect(waiting.find((i) => i.key === 'payouts')).toMatchObject({ count: 3, tone: 'warn', href: '/payouts' });
    expect(waiting.find((i) => i.key === 'payouts')!.detail).toContain('₹12,345');
    const unprepared = attentionList({ ...quiet, payout_week_prepared: false }, () => '');
    expect(unprepared.find((i) => i.key === 'payouts')!.detail).toBe("Last week's payouts have not been prepared yet.");
  });
});
