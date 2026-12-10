import { BRAND, formatINR, formatIndianMobile } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../components/action-form.tsx';
import { CATEGORY_LABEL } from '../../../../lib/complaints.ts';
import { dateTime } from '../../../../lib/format.ts';
import { BOOKING_PILL, fetchBooking, fetchBookingRatings } from '../../../../lib/lookup.ts';
import { requireAdmin } from '../../../../lib/session.ts';
import { markRefundSentAction, staffRefundAction } from '../actions.ts';

export const metadata: Metadata = { title: 'Booking' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SEAT: Record<string, string> = { active: 'Booked', cancelled: 'Cancelled', released: 'Let go' };
const PAYMENT: Record<string, string> = { created: 'Started, not paid', authorized: 'Authorised', captured: 'Paid', failed: 'Failed' };
const REFUND: Record<string, { label: string; className: string }> = {
  processed: { label: 'Refunded', className: 'pill pos' },
  pending: { label: 'With Razorpay', className: 'pill' },
  failed: { label: 'To send by hand', className: 'pill warn' },
};
const REFUND_REASON: Record<string, string> = {
  passenger_cancellation: 'Passenger cancelled',
  driver_cancellation: 'Driver cancelled the trip',
  paid_after_hold_expired: 'Paid after the hold ended',
  admin_decision: 'Staff decision',
  duplicate_payment: 'Paid twice',
};
const CANCELLED_BY: Record<string, string> = { passenger: 'the passenger', driver: 'the driver', admin: `${BRAND.name} staff`, system: BRAND.name };

/** One booking, everything support needs on one screen: seats, money in and out, and what has happened (D86, D87). */
export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { client } = await requireAdmin();
  const b = UUID.test(id) ? await fetchBooking(client, id) : null;
  if (b === null) notFound();
  const ratings = await fetchBookingRatings(client, b.id);

  const pill = BOOKING_PILL[b.status];
  const refunded = b.refunds.reduce((sum, r) => sum + r.amount_paise, 0);

  return (
    <>
      <div className="crumbs">
        <Link href="/bookings">Bookings</Link>
        <span className="muted" aria-hidden="true">
          /
        </span>
        <h1 className="mono">{b.code}</h1>
        <span className={pill.className}>{pill.label}</span>
      </div>
      <p className="facts" style={{ marginBottom: 20 }}>
        <span>
          {b.passenger_name ?? 'Name not given'}
          {b.passenger_phone !== null && (
            <>
              {' · '}
              <a className="text-link num" href={`tel:+${b.passenger_phone}`}>
                {formatIndianMobile(b.passenger_phone)}
              </a>
            </>
          )}
        </span>
        <span>
          <Link className="text-link" href={`/trips/${b.trip_id}`}>
            {b.trip_label}
          </Link>
          , {dateTime(b.departure_at)}
        </span>
        <span>
          {b.pickup} to {b.drop}
        </span>
      </p>

      {b.status === 'cancelled' && (
        <p className="notice">
          Cancelled {b.cancelled_at === null ? '' : dateTime(b.cancelled_at)} by {CANCELLED_BY[b.cancelled_by ?? 'system']}
          {b.cancel_reason === null ? '.' : `: ${b.cancel_reason}`}
        </p>
      )}

      <div className="case">
        <div className="case-main">
          <section aria-labelledby="seats-heading">
            <h2 id="seats-heading">Seats</h2>
            <table className="queue compact">
              <thead>
                <tr>
                  <th scope="col">Seat</th>
                  <th scope="col">Passenger</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">
                    Price
                  </th>
                </tr>
              </thead>
              <tbody>
                {b.seats.map((s) => (
                  <tr key={s.seat_code}>
                    <td className="mono">{s.seat_code}</td>
                    <td>{s.name}</td>
                    <td>
                      {SEAT[s.status]}
                      {s.fee_paise > 0 && <span className="muted"> · fee {formatINR(s.fee_paise)}</span>}
                    </td>
                    <td className="num">{formatINR(s.price_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section aria-labelledby="money-heading">
            <h2 id="money-heading">Money</h2>
            <dl className="ledger">
              <div>
                <dt>Paid by the passenger</dt>
                <dd className="num">{formatINR(b.total_paise)}</dd>
              </div>
              <div className="sub-line">
                <dt>Fare, without GST</dt>
                <dd className="num">{formatINR(b.fare_paise)}</dd>
              </div>
              <div className="sub-line">
                <dt>GST</dt>
                <dd className="num">{formatINR(b.gst_paise)}</dd>
              </div>
              <div className="sub-line">
                <dt>{BRAND.name}’s commission</dt>
                <dd className="num">{formatINR(b.commission_paise)}</dd>
              </div>
              {b.cancellation_fee_paise > 0 && (
                <div>
                  <dt>Cancellation fee kept</dt>
                  <dd className="num">{formatINR(b.cancellation_fee_paise)}</dd>
                </div>
              )}
              <div>
                <dt>Refunded or on its way</dt>
                <dd className="num">{formatINR(refunded)}</dd>
              </div>
            </dl>

            {b.payments.length > 0 && (
              <table className="queue compact">
                <caption className="table-title">Payments</caption>
                <thead>
                  <tr>
                    <th scope="col">Razorpay payment</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="num">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {b.payments.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="mono">{p.provider_payment_id ?? '—'}</div>
                        <div className="line2 num">{dateTime(p.captured_at ?? p.created_at)}</div>
                      </td>
                      <td>
                        {PAYMENT[p.status]}
                        {p.method !== null && <span className="muted"> · {p.method}</span>}
                      </td>
                      <td className="num">{formatINR(p.amount_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {b.refunds.length > 0 && (
              <table className="queue compact">
                <caption className="table-title">Refunds</caption>
                <thead>
                  <tr>
                    <th scope="col">Why</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="num">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {b.refunds.map((r) => {
                    const rp = REFUND[r.status]!;
                    return (
                      <tr key={r.id}>
                        <td>
                          <div>
                            {REFUND_REASON[r.reason] ?? r.reason}
                            {r.by !== null && <span className="muted"> · {r.by}</span>}
                          </div>
                          {r.note !== null && <div className="line2">{r.note}</div>}
                          {r.driver_at_fault && <div className="line2">Taken from the driver’s earnings (driver at fault)</div>}
                          {r.status === 'failed' && (
                            <details className="inline-details">
                              <summary className="text-link">Record it as sent by hand</summary>
                              <ActionForm action={markRefundSentAction} hidden={{ refundId: r.id }} submit="Record as sent">
                                <label className="field">
                                  <span>Bank or UPI reference of the transfer</span>
                                  <input name="reference" className="input mono" required minLength={4} maxLength={80} autoComplete="off" />
                                </label>
                              </ActionForm>
                            </details>
                          )}
                        </td>
                        <td>
                          <span className={rp.className}>{rp.label}</span>
                          <div className="line2 num">{dateTime(r.processed_at ?? r.created_at)}</div>
                        </td>
                        <td className="num">{formatINR(r.amount_paise)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <aside className="case-side" aria-label="Refund and related">
          {b.refundable_paise > 0 ? (
            <section className="panel open" aria-labelledby="refund-heading">
              <h2 id="refund-heading">Give a refund</h2>
              <p className="muted">
                Up to {formatINR(b.refundable_paise)}. It goes back to how they paid. It comes from {BRAND.name}’s share, unless the driver was at fault.
              </p>
              <ActionForm action={staffRefundAction} hidden={{ bookingId: b.id }} submit="Refund" tone="danger">
                <label className="field">
                  <span>Amount in rupees</span>
                  <input name="amount" className="input num" inputMode="decimal" required placeholder="100" autoComplete="off" />
                </label>
                <label className="field">
                  <span>Why (kept with the refund)</span>
                  <input name="note" className="input" required minLength={5} maxLength={300} placeholder="For example: complaint about a 40-minute delay" />
                </label>
                <label className="check">
                  <input type="checkbox" name="driverAtFault" />
                  <span>
                    Driver at fault: take it from the driver’s earnings. They see this reason in Earnings.
                  </span>
                </label>
              </ActionForm>
            </section>
          ) : (
            <p className="empty-frame">{b.payments.some((p) => p.status === 'captured') ? 'Everything paid has been refunded.' : 'Nothing was paid, so there is nothing to refund.'}</p>
          )}

          <dl className="kv">
            <div>
              <dt>Booked</dt>
              <dd className="num">{dateTime(b.created_at)}</dd>
            </div>
            {b.contact_phone !== null && b.contact_phone !== b.passenger_phone && (
              <div>
                <dt>Contact number given</dt>
                <dd className="num">{formatIndianMobile(b.contact_phone)}</dd>
              </div>
            )}
            <div>
              <dt>Complaints</dt>
              <dd>
                {b.complaints.length === 0
                  ? 'None'
                  : b.complaints.map((c) => (
                      <Link key={c.id} className="text-link block" href={`/complaints/${c.id}`}>
                        {CATEGORY_LABEL[c.category as keyof typeof CATEGORY_LABEL] ?? 'Complaint'}, {dateTime(c.created_at)}
                      </Link>
                    ))}
              </dd>
            </div>
            <div>
              <dt>Ratings</dt>
              <dd>
                {ratings.ratings.length === 0
                  ? 'None given'
                  : ratings.ratings.map((r) => (
                      <div key={r.direction}>
                        {r.direction === 'passenger_to_driver' ? 'Passenger rated the driver' : 'Driver rated the passenger'}: {r.stars} of 5
                        {r.comment !== null && <div className="muted">“{r.comment}”</div>}
                      </div>
                    ))}
                {ratings.passenger.count > 0 && ratings.passenger.avg !== null && (
                  <div className="muted">
                    Passenger’s average from drivers: {ratings.passenger.avg.toFixed(1)} from {ratings.passenger.count}{' '}
                    {ratings.passenger.count === 1 ? 'ride' : 'rides'}
                  </div>
                )}
              </dd>
            </div>
            <div>
              <dt>SOS</dt>
              <dd>
                {b.sos.length === 0
                  ? 'None'
                  : b.sos.map((a) => (
                      <Link key={a.id} className="text-link block" href="/sos?all=1">
                        {dateTime(a.created_at)} ({a.status})
                      </Link>
                    ))}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </>
  );
}
