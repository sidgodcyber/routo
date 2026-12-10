import { describe, expect, it } from 'vitest';
import { type LedgerEntry, groupEarnings, maskAccountNumber, parsePayoutAccount, payoutAccountSummary } from './earnings.ts';

const blank = { holder: 'Kamal Negi', account: '', confirmAccount: '', ifsc: '', upi: '' };

describe('bank or UPI details for payouts (D99)', () => {
  it('takes a bank account with its IFSC, typed twice, tidying spaces and case', () => {
    expect(parsePayoutAccount({ ...blank, account: '1234 5678 9012', confirmAccount: '123456789012', ifsc: ' sbin0001234 ' })).toEqual({
      ok: true,
      account: { account_holder_name: 'Kamal Negi', bank_account_number: '123456789012', ifsc: 'SBIN0001234', upi_vpa: null },
    });
  });

  it('takes a UPI ID alone', () => {
    expect(parsePayoutAccount({ ...blank, upi: 'kamal.negi@okaxis' })).toEqual({
      ok: true,
      account: { account_holder_name: 'Kamal Negi', bank_account_number: null, ifsc: null, upi_vpa: 'kamal.negi@okaxis' },
    });
  });

  it('says what is wrong with each field', () => {
    expect(parsePayoutAccount({ ...blank, holder: ' ', account: '12AB', confirmAccount: '12AB', ifsc: 'SBIN1234', upi: 'kamal' })).toEqual({
      ok: false,
      errors: {
        holder: 'Write the name as the bank has it.',
        account: 'An account number is 9 to 18 digits.',
        ifsc: 'An IFSC is 11 characters, like SBIN0001234. It is on your passbook or cheque.',
        upi: 'A UPI ID looks like name@bank.',
      },
    });
    expect(parsePayoutAccount({ ...blank, account: '123456789012', confirmAccount: '123456789013', ifsc: 'SBIN0001234' })).toMatchObject({
      ok: false,
      errors: { confirmAccount: 'The two account numbers are not the same.' },
    });
    expect(parsePayoutAccount(blank)).toEqual({ ok: false, errors: { form: 'Add a bank account or a UPI ID, so we can pay you.' } });
  });

  it('shows only the last four digits back', () => {
    expect(maskAccountNumber('123456789012')).toBe('•••• 9012');
    expect(payoutAccountSummary({ account_holder_name: 'K', bank_account_number: '123456789012', ifsc: 'SBIN0001234', upi_vpa: 'k@ok' })).toBe(
      'SBIN0001234 •••• 9012 · k@ok',
    );
    expect(payoutAccountSummary(null)).toBeNull();
  });
});

describe('the ledger grouped for Earnings (D99, D100)', () => {
  const trip = { trip_id: 't1', trip_label: 'Haldwani to Delhi', departure_at: '2026-12-01T00:30:00Z' };
  const none = { trip_id: null, trip_label: null, departure_at: null };
  const entries: LedgerEntry[] = [
    { id: 6, entry_type: 'payout', amount_paise: -80000, note: 'Payout for 23/11 to 29/11/2026', created_at: '2026-12-01T06:00:00Z', ...none },
    { id: 5, entry_type: 'refund_reversal', amount_paise: -15000, note: 'Driver at fault: did not come to the pickup', created_at: '2026-12-01T05:00:00Z', ...trip },
    { id: 4, entry_type: 'commission', amount_paise: -6500, note: null, created_at: '2026-12-01T04:00:00Z', ...trip },
    { id: 3, entry_type: 'trip_fare', amount_paise: 65000, note: null, created_at: '2026-12-01T04:00:00Z', ...trip },
    { id: 2, entry_type: 'commission', amount_paise: -6500, note: null, created_at: '2026-12-01T04:00:00Z', ...trip },
    { id: 1, entry_type: 'trip_fare', amount_paise: 65000, note: null, created_at: '2026-12-01T04:00:00Z', ...trip },
  ];

  it('adds up a trip\'s fares and commission, and keeps a deduction on its own line with its reason', () => {
    const [payout, tripGroup] = groupEarnings(entries);
    expect(payout).toMatchObject({ title: 'Paid to you', isTrip: false, net_paise: -80000 });
    expect(tripGroup).toEqual({
      key: 't1',
      title: 'Haldwani to Delhi',
      at: '2026-12-01T00:30:00Z',
      isTrip: true,
      net_paise: 102000,
      lines: [
        { label: 'Fares', amount_paise: 130000, note: null },
        { label: 'Commission', amount_paise: -13000, note: null },
        { label: 'Refund taken from your earnings', amount_paise: -15000, note: 'Driver at fault: did not come to the pickup' },
      ],
    });
  });

  it('is empty when nothing has been earned yet', () => {
    expect(groupEarnings([])).toEqual([]);
  });
});
