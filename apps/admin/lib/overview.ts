/**
 * The overview (D83): what needs a person now, and today's trips. One
 * database call; it answers only for admins.
 */
import { formatINR } from '@routo/shared';
import { z } from 'zod';
import type { AdminClient } from './kyc-review.ts';

const count = z.number().int().nonnegative();

const overviewSchema = z.object({
  sos_open: count,
  sos_oldest_open_at: z.string().nullable(),
  sos_acknowledged: count,
  texts_not_delivered: count,
  oncall_set: z.boolean(),
  backup_set: z.boolean(),
  complaints_open: count,
  complaints_overdue: count,
  complaints_due_soon: count,
  complaints_unassigned: count,
  kyc_drivers: count,
  kyc_vehicles: count,
  kyc_oldest_at: z.string().nullable(),
  refunds_to_send: count,
  refunds_to_send_paise: count,
  payouts_to_send: count,
  payouts_to_send_paise: count,
  payout_week_prepared: z.boolean(),
  trips_today: z.record(z.string(), count),
  seats_today: count,
  running_now: count,
});

export type Overview = z.infer<typeof overviewSchema>;

export async function fetchOverview(client: AdminClient): Promise<Overview> {
  const { data, error } = await client.rpc('ops_overview');
  if (error) throw error;
  return overviewSchema.parse(data);
}

/** One line of "needs someone now": what, how many, and where to go. */
export interface Attention {
  key: string;
  label: string;
  count: number;
  detail: string;
  href: string;
  tone: 'neg' | 'warn' | 'none';
}

/**
 * The work waiting, most urgent first. Items with nothing waiting stay in
 * the list with a zero, so staff can see they were checked.
 */
export function attentionList(o: Overview, waited: (since: string) => string): Attention[] {
  const kyc = o.kyc_drivers + o.kyc_vehicles;
  return [
    {
      key: 'sos',
      label: 'Open SOS',
      count: o.sos_open,
      detail:
        o.sos_open === 0
          ? o.sos_acknowledged === 0
            ? 'None open.'
            : `${o.sos_acknowledged} being handled.`
          : `Nobody has picked up the oldest for ${waited(o.sos_oldest_open_at!)}.`,
      href: '/sos',
      tone: o.sos_open > 0 ? 'neg' : 'none',
    },
    {
      key: 'complaints',
      label: 'Complaints past their deadline',
      count: o.complaints_overdue,
      detail:
        o.complaints_open === 0
          ? 'No complaint is open.'
          : `${o.complaints_open} open, ${o.complaints_due_soon} due in the next 6 hours, ${o.complaints_unassigned} not taken by anyone.`,
      href: '/complaints',
      tone: o.complaints_overdue > 0 ? 'neg' : o.complaints_due_soon > 0 ? 'warn' : 'none',
    },
    {
      key: 'refunds',
      label: 'Refunds to send by hand',
      count: o.refunds_to_send,
      detail: o.refunds_to_send === 0 ? 'Razorpay has taken every refund.' : 'Razorpay did not take them; send from the bank and record the reference.',
      href: '/payments',
      tone: o.refunds_to_send > 0 ? 'warn' : 'none',
    },
    {
      key: 'payouts',
      label: 'Payouts to send',
      count: o.payouts_to_send,
      detail:
        o.payouts_to_send > 0
          ? `${formatINR(o.payouts_to_send_paise)} to drivers; send each by bank or UPI and record the reference.`
          : o.payout_week_prepared
            ? 'Last week is paid.'
            : "Last week's payouts have not been prepared yet.",
      href: '/payouts',
      tone: o.payouts_to_send > 0 ? 'warn' : 'none',
    },
    {
      key: 'kyc',
      label: 'Waiting for KYC review',
      count: kyc,
      detail:
        kyc === 0
          ? 'Nobody is waiting.'
          : `${o.kyc_drivers} ${o.kyc_drivers === 1 ? 'driver' : 'drivers'}, ${o.kyc_vehicles} ${o.kyc_vehicles === 1 ? 'vehicle' : 'vehicles'}${
              o.kyc_oldest_at === null ? '' : `; the longest has waited ${waited(o.kyc_oldest_at)}`
            }.`,
      href: '/kyc',
      tone: kyc > 0 ? 'warn' : 'none',
    },
    {
      key: 'texts',
      label: 'SOS texts not delivered this week',
      count: o.texts_not_delivered,
      detail: o.texts_not_delivered === 0 ? 'Every SOS text went out.' : 'See why on the SOS page.',
      href: '/sos?all=1',
      tone: o.texts_not_delivered > 0 ? 'warn' : 'none',
    },
  ];
}

export const TRIP_STATUS_LABEL: Record<string, string> = {
  scheduled: 'Taking bookings',
  booking_closed: 'Bookings closed',
  in_progress: 'On the road',
  completed: 'Ended',
  cancelled: 'Cancelled',
};
