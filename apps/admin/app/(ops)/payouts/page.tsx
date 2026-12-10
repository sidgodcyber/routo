import { formatINR, formatIndianDate, formatIndianMobile } from '@routo/shared';
import type { Metadata } from 'next';
import { ActionForm } from '../../../components/action-form.tsx';
import { dateTime } from '../../../lib/format.ts';
import { type PayoutRow, bankDetailsChangedRecently, fetchPayouts, payoutDestination } from '../../../lib/payouts.ts';
import { requireAdmin } from '../../../lib/session.ts';
import { markPayoutPaidAction, preparePayoutsAction, releasePayoutAction } from './actions.ts';

export const metadata: Metadata = { title: 'Payouts' };

const STATUS: Record<PayoutRow['status'], { label: string; className: string }> = {
  pending: { label: 'To send', className: 'pill warn' },
  paid: { label: 'Paid', className: 'pill pos' },
  failed: { label: 'Bank returned it', className: 'pill neg' },
  cancelled: { label: 'Held back', className: 'pill' },
};

function period(p: Pick<PayoutRow, 'period_start' | 'period_end'>): string {
  return `${formatIndianDate(p.period_start)} to ${formatIndianDate(p.period_end)}`;
}

/** The weekly run (rule 9, D30, D99): prepare last week, send each payout by bank or UPI, record the reference. */
export default async function PayoutsPage() {
  const { client } = await requireAdmin();
  const view = await fetchPayouts(client);
  const pending = view.payouts.filter((p) => p.status === 'pending');
  const done = view.payouts.filter((p) => p.status !== 'pending');
  const toSend = pending.reduce((sum, p) => sum + p.amount_paise, 0);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Payouts</h1>
          <p className="sub">
            {pending.length === 0
              ? 'Nothing waiting to be sent.'
              : `${pending.length === 1 ? '1 payout' : `${pending.length} payouts`} to send, ${formatINR(toSend)} in all.`}
          </p>
        </div>
      </div>

      <div className="report-sections">
        <section aria-labelledby="week-heading">
          <h2 id="week-heading">
            Last week: {formatIndianDate(view.week_start)} to {formatIndianDate(view.week_end)}
          </h2>
          <p className="muted">
            Drivers are paid each week for what their ledger adds up to by Sunday night: fares, less commission and any deductions. A balance below
            zero waits for a later week. Preparing twice changes nothing.
          </p>
          <ActionForm action={preparePayoutsAction} submit={view.week_prepared ? 'Prepare again for anyone missed' : 'Prepare last week’s payouts'} tone="primary" />
        </section>

        <section aria-labelledby="pending-heading">
          <h2 id="pending-heading">To send</h2>
          {pending.length === 0 ? (
            <p className="empty-frame">Nothing to send.</p>
          ) : (
            <table className="queue">
              <caption className="visually-hidden">Payouts waiting to be sent, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Driver</th>
                  <th scope="col">Send to</th>
                  <th scope="col" className="num">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {pending.map((p) => {
                  const destination = payoutDestination(p);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="name">{p.driver_name ?? 'Name not given'}</div>
                        <div className="line2 num">{p.driver_phone === null ? '—' : formatIndianMobile(p.driver_phone)}</div>
                        <div className="line2">
                          {period(p)} · {p.entries} {p.entries === 1 ? 'entry' : 'entries'}
                        </div>
                      </td>
                      <td>
                        {destination.length === 0 ? (
                          <p className="form-error">No bank or UPI details yet. Ask the driver to add them in Doorway Partner, or hold this payout back.</p>
                        ) : (
                          destination.map((line) => (
                            <div key={line} className="mono">
                              {line}
                            </div>
                          ))
                        )}
                        {bankDetailsChangedRecently(p.account_changed_at, p.created_at) && (
                          <p className="notice">Bank details changed on {dateTime(p.account_changed_at!)}. Call the driver to confirm before sending.</p>
                        )}
                        <details className="inline-details">
                          <summary className="text-link">Record it as paid</summary>
                          <ActionForm action={markPayoutPaidAction} hidden={{ payoutId: p.id }} submit="Record as paid" tone="primary">
                            <label className="field">
                              <span>Bank or UPI reference of the transfer (UTR)</span>
                              <input name="reference" className="input mono" required minLength={6} maxLength={40} autoComplete="off" />
                            </label>
                          </ActionForm>
                        </details>
                        <details className="inline-details">
                          <summary className="text-link">Not sent this week</summary>
                          <ActionForm action={releasePayoutAction} hidden={{ payoutId: p.id }} submit="Stop this payout" tone="danger">
                            <label className="field">
                              <span>What happened</span>
                              <select name="outcome" className="input" defaultValue="failed">
                                <option value="failed">The bank returned the transfer</option>
                                <option value="cancelled">Held back by staff</option>
                              </select>
                            </label>
                            <label className="field">
                              <span>Why (the driver sees this)</span>
                              <input name="note" className="input" required minLength={5} maxLength={300} placeholder="For example: wrong IFSC, the driver is fixing it" />
                            </label>
                          </ActionForm>
                        </details>
                      </td>
                      <td className="num">{formatINR(p.amount_paise)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        <section aria-labelledby="owed-heading">
          <h2 id="owed-heading">Owed so far</h2>
          <p className="muted">Ledger entries not in any payout yet, including this week’s. Below zero means deductions waiting for later fares.</p>
          {view.balances.length === 0 ? (
            <p className="empty-frame">Every driver is settled.</p>
          ) : (
            <table className="queue">
              <caption className="visually-hidden">What each driver is owed, most first</caption>
              <thead>
                <tr>
                  <th scope="col">Driver</th>
                  <th scope="col">Bank or UPI</th>
                  <th scope="col" className="num">
                    Owed
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.balances.map((b) => (
                  <tr key={b.driver_id}>
                    <td className="name">{b.driver_name ?? 'Name not given'}</td>
                    <td>{b.has_account ? 'Added' : <span className="pill warn">Not added</span>}</td>
                    <td className="num">{formatINR(b.owed_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section aria-labelledby="history-heading">
          <h2 id="history-heading">Last 60 days</h2>
          {done.length === 0 ? (
            <p className="empty-frame">No payout has been sent yet.</p>
          ) : (
            <table className="queue">
              <caption className="visually-hidden">Payouts sent or stopped, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Driver</th>
                  <th scope="col">What happened</th>
                  <th scope="col" className="num">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {done.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="name">{p.driver_name ?? 'Name not given'}</div>
                      <div className="line2">{period(p)}</div>
                    </td>
                    <td>
                      <span className={STATUS[p.status].className}>{STATUS[p.status].label}</span>
                      {p.status === 'paid' && (
                        <div className="line2">
                          <span className="mono">{p.bank_reference}</span> · {p.paid_at === null ? '' : dateTime(p.paid_at)}
                          {p.paid_by === null ? '' : ` · ${p.paid_by}`}
                        </div>
                      )}
                      {p.note !== null && <div className="line2">{p.note}</div>}
                    </td>
                    <td className="num">{formatINR(p.amount_paise)}</td>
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
