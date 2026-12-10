/** Phase 8 on the dashboard: where a payout is sent, and the check on bank details that changed just before it (D99). */
import { describe, expect, it } from 'vitest';
import { bankDetailsChangedRecently, payoutDestination } from './payouts.ts';

describe('where a payout is sent (D99)', () => {
  it('shows the account in groups of four with its IFSC, the UPI ID, and the holder', () => {
    expect(
      payoutDestination({ account_holder_name: 'Kamal Negi', bank_account_number: '123456789012', ifsc: 'SBIN0001234', upi_vpa: 'kamal@okaxis' }),
    ).toEqual(['Kamal Negi', 'A/c 1234 5678 9012 · IFSC SBIN0001234', 'UPI kamal@okaxis']);
    expect(payoutDestination({ account_holder_name: 'Kamal Negi', bank_account_number: null, ifsc: null, upi_vpa: 'kamal@okaxis' })).toEqual([
      'Kamal Negi',
      'UPI kamal@okaxis',
    ]);
  });

  it('says nothing when the driver has not added details', () => {
    expect(payoutDestination({ account_holder_name: null, bank_account_number: null, ifsc: null, upi_vpa: null })).toEqual([]);
  });
});

describe('bank details changed just before a payout (D99)', () => {
  it('flags a change in the 7 days before the payout was made, and nothing older', () => {
    const payoutAt = '2026-12-07T04:00:00Z';
    expect(bankDetailsChangedRecently('2026-12-05T10:00:00Z', payoutAt)).toBe(true);
    expect(bankDetailsChangedRecently('2026-11-20T10:00:00Z', payoutAt)).toBe(false);
    expect(bankDetailsChangedRecently(null, payoutAt)).toBe(false);
  });
});
