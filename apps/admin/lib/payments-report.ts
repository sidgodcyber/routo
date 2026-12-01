/**
 * The dashboard's view of payments that need a person (D67, D73). Runs as
 * the signed-in admin; the database functions return nothing to anyone else.
 */
import type { AdminClient } from './kyc-review.ts';

export interface RefundToCheck {
  refundId: string;
  bookingCode: string;
  passengerName: string | null;
  passengerPhone: string | null;
  amountPaise: number;
  reason: 'passenger_cancellation' | 'driver_cancellation' | 'paid_after_hold_expired' | 'admin_decision' | 'duplicate_payment';
  status: 'pending' | 'processed' | 'failed';
  note: string | null;
  providerPaymentId: string | null;
  createdAt: string;
}

export interface UnpaidHoldAccount {
  passengerId: string;
  fullName: string | null;
  phone: string | null;
  unpaidHolds: number;
  trips: number;
  lastAt: string | null;
}

export async function fetchRefundsNeedingAttention(client: AdminClient): Promise<RefundToCheck[]> {
  const { data, error } = await client.rpc('refunds_needing_attention');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    refundId: r.refund_id,
    bookingCode: r.booking_code,
    passengerName: r.passenger_name,
    passengerPhone: r.passenger_phone,
    amountPaise: r.amount_paise,
    reason: r.reason,
    status: r.status,
    note: r.note,
    providerPaymentId: r.provider_payment_id,
    createdAt: r.created_at,
  }));
}

export async function fetchUnpaidHoldAccounts(client: AdminClient, days = 7): Promise<UnpaidHoldAccount[]> {
  const { data, error } = await client.rpc('unpaid_hold_accounts', { p_days: days });
  if (error) throw error;
  return (data ?? []).map((h) => ({
    passengerId: h.passenger_id,
    fullName: h.full_name,
    phone: h.phone,
    unpaidHolds: h.unpaid_holds,
    trips: h.trips,
    lastAt: h.last_at,
  }));
}
