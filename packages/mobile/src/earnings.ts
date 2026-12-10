/**
 * A driver's earnings and payouts (D99): what the ledger says they are owed,
 * payouts on their way or paid, and the bank or UPI details payouts go to.
 * Plain functions over a supabase-js client, so the end-to-end tests run this
 * exact code.
 */
import type { LedgerEntry, PayoutAccount, PayoutStatus } from '@routo/shared';
import type { RoutoClient } from './auth.ts';

export interface PayoutRecord {
  id: string;
  period_start: string;
  period_end: string;
  amount_paise: number;
  status: PayoutStatus;
  bank_reference: string | null;
  paid_at: string | null;
  /** Why it was not sent, when the bank returned it or staff held it. */
  note: string | null;
  created_at: string;
}

export interface Earnings {
  /** Not in any payout yet: what the next weekly payout will pay, or hold back if below zero. */
  unsettled_paise: number;
  /** Prepared and waiting to be sent. */
  pending_paise: number;
  paid_total_paise: number;
  entries: LedgerEntry[];
  payouts: PayoutRecord[];
}

export async function fetchEarnings(client: RoutoClient): Promise<Earnings> {
  const { data, error } = await client.rpc('my_earnings');
  if (error) throw error;
  return data as unknown as Earnings;
}

export async function fetchPayoutAccount(client: RoutoClient, driverId: string): Promise<PayoutAccount | null> {
  const { data, error } = await client
    .from('driver_payout_accounts')
    .select('account_holder_name, bank_account_number, ifsc, upi_vpa')
    .eq('driver_id', driverId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Adds or replaces the details payouts are sent to. Every change is logged for staff (D99). */
export async function savePayoutAccount(client: RoutoClient, driverId: string, account: PayoutAccount): Promise<void> {
  const { error } = await client.from('driver_payout_accounts').upsert({ driver_id: driverId, ...account }, { onConflict: 'driver_id' });
  if (error) throw error;
}
