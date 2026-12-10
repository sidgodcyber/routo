/**
 * Weekly payouts (rule 9, D30, D99): the week to prepare, payouts waiting to
 * be sent with where to send them, and what each driver is owed so far.
 * Runs as the signed-in admin; the database answers only for admins.
 */
import { z } from 'zod';
import type { AdminClient } from './kyc-review.ts';

const payoutSchema = z.object({
  id: z.string(),
  driver_id: z.string(),
  driver_name: z.string().nullable(),
  driver_phone: z.string().nullable(),
  period_start: z.string(),
  period_end: z.string(),
  amount_paise: z.number().int(),
  status: z.enum(['pending', 'paid', 'failed', 'cancelled']),
  bank_reference: z.string().nullable(),
  paid_at: z.string().nullable(),
  paid_by: z.string().nullable(),
  note: z.string().nullable(),
  created_at: z.string(),
  entries: z.number().int(),
  account_holder_name: z.string().nullable(),
  bank_account_number: z.string().nullable(),
  ifsc: z.string().nullable(),
  upi_vpa: z.string().nullable(),
  account_changed_at: z.string().nullable(),
});

const viewSchema = z.object({
  week_start: z.string(),
  week_end: z.string(),
  week_prepared: z.boolean(),
  payouts: z.array(payoutSchema),
  balances: z.array(
    z.object({
      driver_id: z.string(),
      driver_name: z.string().nullable(),
      owed_paise: z.number().int(),
      has_account: z.boolean(),
    }),
  ),
});

export type PayoutRow = z.infer<typeof payoutSchema>;
export type PayoutsView = z.infer<typeof viewSchema>;

export async function fetchPayouts(client: AdminClient): Promise<PayoutsView> {
  const { data, error } = await client.rpc('payouts_admin_view');
  if (error) throw error;
  return viewSchema.parse(data);
}

export async function preparePayouts(client: AdminClient): Promise<number> {
  const { data, error } = await client.rpc('payouts_prepare', {});
  if (error) throw error;
  return data ?? 0;
}

export async function markPayoutPaid(client: AdminClient, payoutId: string, reference: string): Promise<void> {
  const { error } = await client.rpc('payout_mark_paid', { p_payout_id: payoutId, p_reference: reference });
  if (error) throw error;
}

export async function releasePayout(client: AdminClient, payoutId: string, failed: boolean, note: string): Promise<void> {
  const { error } = await client.rpc('payout_release', { p_payout_id: payoutId, p_failed: failed, p_note: note });
  if (error) throw error;
}

/** Where staff send a payout: the bank account (grouped in fours, as on a cheque book) and IFSC, the UPI ID, or nothing yet. */
export function payoutDestination(p: Pick<PayoutRow, 'bank_account_number' | 'ifsc' | 'upi_vpa' | 'account_holder_name'>): string[] {
  const lines: string[] = [];
  if (p.bank_account_number !== null && p.ifsc !== null) {
    lines.push(`A/c ${p.bank_account_number.replace(/(\d{4})(?=\d)/g, '$1 ')} · IFSC ${p.ifsc}`);
  }
  if (p.upi_vpa !== null) lines.push(`UPI ${p.upi_vpa}`);
  if (lines.length > 0 && p.account_holder_name !== null) lines.unshift(p.account_holder_name);
  return lines;
}

/** Bank details changed in the 7 days before the payout was made: a stolen account would do this, so staff check with the driver first. */
export const RECENT_CHANGE_DAYS = 7;

export function bankDetailsChangedRecently(accountChangedAt: string | null, payoutCreatedAt: string): boolean {
  if (accountChangedAt === null) return false;
  const changed = Date.parse(accountChangedAt);
  return Date.parse(payoutCreatedAt) - changed < RECENT_CHANGE_DAYS * 86_400_000;
}
