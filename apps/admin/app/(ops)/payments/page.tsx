import { formatINR, formatIndianMobile } from '@routo/shared';
import type { Metadata } from 'next';
import { dateTime } from '../../../lib/format.ts';
import { type RefundToCheck, type UnpaidHoldAccount, fetchRefundsNeedingAttention, fetchUnpaidHoldAccounts } from '../../../lib/payments-report.ts';
import Link from 'next/link';
import { ActionForm } from '../../../components/action-form.tsx';
import { requireAdmin } from '../../../lib/session.ts';
import { markRefundSentAction } from '../bookings/actions.ts';

export const metadata: Metadata = { title: 'Payments' };

const REASON: Record<RefundToCheck['reason'], string> = {
  passenger_cancellation: 'Passenger cancelled',
  driver_cancellation: 'Driver cancelled the trip',
  paid_after_hold_expired: 'Paid after the hold ended',
  admin_decision: 'Staff decision',
  duplicate_payment: 'Paid twice',
};

/** What needs a person: refunds Razorpay did not take, and accounts holding seats without paying (D67, D73). */
export default async function PaymentsPage() {
  const { client } = await requireAdmin();
  const [refunds, holders] = await Promise.all([fetchRefundsNeedingAttention(client), fetchUnpaidHoldAccounts(client)]);
  const owed = refunds.reduce((sum, r) => sum + r.amountPaise, 0);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Payments</h1>
          <p className="sub">
            {refunds.length === 0
              ? 'Every refund has gone through.'
              : `${refunds.length === 1 ? '1 refund' : `${refunds.length} refunds`} to send by hand, ${formatINR(owed)} in all.`}
          </p>
        </div>
      </div>

      <div className="report-sections">
      <section aria-labelledby="refunds-heading">
        <h2 id="refunds-heading">Refunds to send by hand</h2>
        {refunds.length === 0 ? (
          <p className="empty-frame">Nothing to send. Razorpay has taken every refund.</p>
        ) : (
          <table className="queue">
            <caption className="visually-hidden">Refunds Razorpay did not take, oldest first</caption>
            <thead>
              <tr>
                <th scope="col">Passenger</th>
                <th scope="col">Why</th>
                <th scope="col" className="num">
                  Amount
                </th>
                <th scope="col" className="hide-phone">
                  Razorpay payment
                </th>
                <th scope="col" className="num hide-phone">
                  Since
                </th>
              </tr>
            </thead>
            <tbody>
              {refunds.map((r) => (
                <tr key={r.refundId}>
                  <td>
                    <div className="name">{r.passengerName ?? 'Name not given'}</div>
                    <div className="line2 num">
                      {r.passengerPhone === null ? '—' : formatIndianMobile(r.passengerPhone)} ·{' '}
                      <Link className="text-link mono" href={`/bookings?q=${r.bookingCode}`}>
                        {r.bookingCode}
                      </Link>
                    </div>
                  </td>
                  <td>
                    <div>{REASON[r.reason]}</div>
                    {r.note !== null && <div className="muted">{r.note}</div>}
                    <details className="inline-details">
                      <summary className="text-link">Record it as sent by hand</summary>
                      <ActionForm action={markRefundSentAction} hidden={{ refundId: r.refundId }} submit="Record as sent">
                        <label className="field">
                          <span>Bank or UPI reference of the transfer</span>
                          <input name="reference" className="input mono" required minLength={4} maxLength={80} autoComplete="off" />
                        </label>
                      </ActionForm>
                    </details>
                  </td>
                  <td className="num">{formatINR(r.amountPaise)}</td>
                  <td className="mono hide-phone">{r.providerPaymentId ?? '—'}</td>
                  <td className="num hide-phone">{dateTime(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="holders-heading">
        <h2 id="holders-heading">Holding seats without paying</h2>
        <p className="muted">Accounts that let holds run out or let them go, again and again, in the last 7 days. Each is stopped for a while on the trip concerned.</p>
        {holders.length === 0 ? (
          <p className="empty-frame">Nobody is doing this.</p>
        ) : (
          <table className="queue">
            <caption className="visually-hidden">Accounts with the most unpaid holds first</caption>
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col" className="num">
                  Unpaid holds
                </th>
                <th scope="col" className="num">
                  Trips
                </th>
                <th scope="col" className="num hide-phone">
                  Last
                </th>
              </tr>
            </thead>
            <tbody>
              {holders.map((h: UnpaidHoldAccount) => (
                <tr key={h.passengerId}>
                  <td>
                    <div className="name">{h.fullName ?? 'Name not given'}</div>
                    <div className="line2 num">{h.phone === null ? '—' : formatIndianMobile(h.phone)}</div>
                  </td>
                  <td className="num">{h.unpaidHolds}</td>
                  <td className="num">{h.trips}</td>
                  <td className="num hide-phone">{h.lastAt === null ? '—' : dateTime(h.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      </div>
    </>
  );
}
