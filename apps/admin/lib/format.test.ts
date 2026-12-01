import { describe, expect, it } from 'vitest';
import { validity, waitingFor } from './format.ts';
import { parseDecision } from './kyc-review.ts';

describe('waitingFor', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  it.each([
    ['2026-12-01T09:25:00Z', '35 min'],
    ['2026-12-01T05:00:00Z', '5 h'],
    ['2026-11-29T12:00:00Z', '46 h'],
    ['2026-11-28T10:00:00Z', '3 days'],
    ['2026-12-01T10:05:00Z', '0 min'],
  ])('%s is %s', (since, expected) => {
    expect(waitingFor(since, now)).toBe(expected);
  });
});

describe('validity', () => {
  const today = '2026-12-01';
  it('says how long a document has left, and flags the last 60 days', () => {
    expect(validity('2028-06-30', today)).toEqual({ text: 'Valid until 30/06/2028, 18 months left', soon: false });
    expect(validity('2031-06-30', today)).toEqual({ text: 'Valid until 30/06/2031, 4 years left', soon: false });
    expect(validity('2026-12-13', today)).toEqual({ text: 'Valid until 13/12/2026, 12 days left', soon: true });
    expect(validity('2026-12-01', today)).toEqual({ text: 'Expires today, 01/12/2026', soon: true });
    expect(validity('2026-11-01', today)).toEqual({ text: 'Expired on 01/11/2026', soon: true });
    expect(validity(null, today)).toBeNull();
  });
});

describe('parseDecision', () => {
  it('approves without a note and rejects only with a reason the driver can act on', () => {
    expect(parseDecision('approved', '')).toEqual({ decision: 'approved' });
    expect(parseDecision('rejected', '  Photo is blurred  ')).toEqual({ decision: 'rejected', note: 'Photo is blurred' });
    expect(parseDecision('rejected', 'no')).toEqual({ error: 'Say what the driver needs to fix (at least 5 characters).' });
    expect(parseDecision('rejected', 'x'.repeat(301))).toEqual({ error: 'Keep the reason under 300 characters.' });
    expect(parseDecision('suspended', '')).toEqual({ error: 'Choose approve or reject.' });
  });
});
