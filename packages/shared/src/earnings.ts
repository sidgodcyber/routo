/**
 * A driver's earnings and payouts (rule 9, D30, D99, D100): checking the bank
 * or UPI details they are paid to, the words for each ledger entry, and the
 * ledger grouped by trip for Doorway Partner's Earnings tab. The database
 * holds the same rules for bank details as checks.
 */

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const UPI_PATTERN = /^[A-Za-z0-9._-]{2,}@[A-Za-z0-9]{2,}$/;
export const ACCOUNT_NUMBER_PATTERN = /^[0-9]{9,18}$/;

export interface PayoutAccountInput {
  holder: string;
  account: string;
  confirmAccount: string;
  ifsc: string;
  upi: string;
}

export interface PayoutAccount {
  account_holder_name: string;
  bank_account_number: string | null;
  ifsc: string | null;
  upi_vpa: string | null;
}

export type PayoutAccountErrors = Partial<Record<keyof PayoutAccountInput | 'form', string>>;

/**
 * Checks what the driver typed. A bank account needs its IFSC and the number
 * typed twice; a UPI ID works alone; either or both may be given.
 */
export function parsePayoutAccount(input: PayoutAccountInput): { ok: true; account: PayoutAccount } | { ok: false; errors: PayoutAccountErrors } {
  const errors: PayoutAccountErrors = {};
  const holder = input.holder.trim().replace(/\s+/g, ' ');
  const account = input.account.replace(/[\s-]/g, '');
  const confirm = input.confirmAccount.replace(/[\s-]/g, '');
  const ifsc = input.ifsc.trim().toUpperCase();
  const upi = input.upi.trim();

  if (holder.length < 2 || holder.length > 80) errors.holder = 'Write the name as the bank has it.';

  const wantsBank = account !== '' || ifsc !== '';
  if (wantsBank) {
    if (!ACCOUNT_NUMBER_PATTERN.test(account)) errors.account = 'An account number is 9 to 18 digits.';
    else if (confirm !== account) errors.confirmAccount = 'The two account numbers are not the same.';
    if (!IFSC_PATTERN.test(ifsc)) errors.ifsc = 'An IFSC is 11 characters, like SBIN0001234. It is on your passbook or cheque.';
  }
  if (upi !== '' && !UPI_PATTERN.test(upi)) errors.upi = 'A UPI ID looks like name@bank.';
  if (!wantsBank && upi === '') errors.form = 'Add a bank account or a UPI ID, so we can pay you.';

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    account: {
      account_holder_name: holder,
      bank_account_number: wantsBank ? account : null,
      ifsc: wantsBank ? ifsc : null,
      upi_vpa: upi === '' ? null : upi,
    },
  };
}

/** "•••• 9012": enough for the driver to recognise their account. */
export function maskAccountNumber(account: string): string {
  return `•••• ${account.slice(-4)}`;
}

/** Where payouts go, in one line: "SBIN0001234 •••• 9012" and/or the UPI ID. */
export function payoutAccountSummary(account: PayoutAccount | null): string | null {
  if (account === null) return null;
  const parts: string[] = [];
  if (account.bank_account_number !== null) parts.push(`${account.ifsc ?? ''} ${maskAccountNumber(account.bank_account_number)}`.trim());
  if (account.upi_vpa !== null) parts.push(account.upi_vpa);
  return parts.join(' · ');
}

export type LedgerEntryType = 'trip_fare' | 'commission' | 'refund_reversal' | 'adjustment' | 'payout';

export const LEDGER_LABEL: Record<LedgerEntryType, string> = {
  trip_fare: 'Fares',
  commission: 'Commission',
  refund_reversal: 'Refund taken from your earnings',
  adjustment: 'Correction by Doorway',
  payout: 'Paid to you',
};

export interface LedgerEntry {
  id: number;
  entry_type: LedgerEntryType;
  amount_paise: number;
  note: string | null;
  created_at: string;
  trip_id: string | null;
  trip_label: string | null;
  departure_at: string | null;
}

export interface EarningsLine {
  label: string;
  amount_paise: number;
  /** Why, for deductions and corrections: the reason staff gave (D100). */
  note: string | null;
}

export interface EarningsGroup {
  key: string;
  /** "Haldwani to Delhi" for a trip; the first line's label otherwise. */
  title: string;
  /** The trip's departure, or when the entry was made. */
  at: string;
  isTrip: boolean;
  lines: EarningsLine[];
  net_paise: number;
}

/**
 * The ledger as the driver reads it, newest first: one group per trip, with
 * its fares and commission added up and each deduction on its own line with
 * its reason; payouts and corrections not tied to a trip stand alone.
 */
export function groupEarnings(entries: readonly LedgerEntry[]): EarningsGroup[] {
  const groups = new Map<string, EarningsGroup>();
  for (const e of entries) {
    const key = e.trip_id ?? `entry-${e.id}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        key,
        title: e.trip_id !== null ? (e.trip_label ?? 'Trip') : LEDGER_LABEL[e.entry_type],
        at: e.departure_at ?? e.created_at,
        isTrip: e.trip_id !== null,
        lines: [],
        net_paise: 0,
      };
      groups.set(key, group);
    }
    group.net_paise += e.amount_paise;
    // Fares and commission add up into one line each; anything with a reason keeps its own line.
    const summed = e.entry_type === 'trip_fare' || e.entry_type === 'commission';
    const existing = summed ? group.lines.find((l) => l.label === LEDGER_LABEL[e.entry_type]) : undefined;
    if (existing !== undefined) existing.amount_paise += e.amount_paise;
    else group.lines.push({ label: LEDGER_LABEL[e.entry_type], amount_paise: e.amount_paise, note: summed ? null : e.note });
  }
  const order: Record<string, number> = { Fares: 0, Commission: 1 };
  for (const g of groups.values()) g.lines.sort((a, b) => (order[a.label] ?? 2) - (order[b.label] ?? 2));
  return [...groups.values()];
}

export type PayoutStatus = 'pending' | 'paid' | 'failed' | 'cancelled';

export const PAYOUT_STATUS_LABEL: Record<PayoutStatus, string> = {
  pending: 'On its way',
  paid: 'Paid',
  failed: 'Bank returned it',
  cancelled: 'Held back',
};
