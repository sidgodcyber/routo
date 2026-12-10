import { formatIndianMobile } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm } from '../../../../components/action-form.tsx';
import { CATEGORY_LABEL, STATUS_PILL, deadline, fetchComplaint } from '../../../../lib/complaints.ts';
import { dateTime } from '../../../../lib/format.ts';
import { requireAdmin } from '../../../../lib/session.ts';
import { closeComplaintAction, noteComplaintAction, takeComplaintAction } from '../actions.ts';

export const metadata: Metadata = { title: 'Complaint' };

const STEP: Record<string, string> = {
  open: 'Raised',
  in_review: 'Taken',
  resolved: 'Resolved',
  rejected: 'Closed, not upheld',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One complaint: what happened, who is on it, the deadline, and every step so far. */
export default async function ComplaintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { client, account } = await requireAdmin();
  const c = UUID.test(id) ? await fetchComplaint(client, id) : null;
  if (c === null) notFound();

  const open = c.status === 'open' || c.status === 'in_review';
  const due = deadline(c.respond_by);
  const pill = STATUS_PILL[c.status];
  const mine = c.assigned_to === account.user_id;

  return (
    <>
      <div className="crumbs">
        <Link href="/complaints">Complaints</Link>
        <span className="muted" aria-hidden="true">
          /
        </span>
        <h1>{CATEGORY_LABEL[c.category]}</h1>
        <span className={pill.className}>{pill.label}</span>
      </div>
      <p className="facts" style={{ marginBottom: 20 }}>
        <span>Raised {dateTime(c.created_at)}</span>
        {open ? (
          <span className={due.late ? 'late' : due.soon ? 'soon' : undefined}>
            {due.text} ({dateTime(c.respond_by)})
          </span>
        ) : (
          c.resolved_at !== null && <span>Closed {dateTime(c.resolved_at)}</span>
        )}
        {c.assigned_to_name !== null && <span>Handled by {mine ? 'you' : c.assigned_to_name}</span>}
      </p>

      <div className="case">
        <div className="case-main">
          <section aria-labelledby="what-heading">
            <h2 id="what-heading">What they said</h2>
            <blockquote className="said">{c.description}</blockquote>
          </section>

          {!open && c.resolution !== null && (
            <section aria-labelledby="decided-heading">
              <h2 id="decided-heading">What was decided</h2>
              <p>{c.resolution}</p>
            </section>
          )}

          {open && (
            <section className="decision" aria-label="Handle this complaint">
              <div className="decision-state">
                <strong>{c.status === 'open' ? 'Nobody has taken this yet.' : mine ? 'This is yours.' : `${c.assigned_to_name ?? 'Someone'} is handling this.`}</strong>
                <span className="muted">Call them first if it needs talking through. What you write when you close it is shown to them in the app.</span>
              </div>
              <div className="decision-actions">
                {!mine && <ActionForm action={takeComplaintAction} hidden={{ id: c.id }} submit={c.status === 'open' ? 'Take it' : 'Take it over'} tone="primary" className="inline-form" />}
              </div>
            </section>
          )}

          {open && (
            <div className="case-forms">
              <details className="panel" open={mine}>
                <summary>Close the complaint</summary>
                <ActionForm action={closeComplaintAction} hidden={{ id: c.id }} submit="Close it" tone="primary">
                  <fieldset className="choice">
                    <legend>Outcome</legend>
                    <label>
                      <input type="radio" name="outcome" value="resolved" defaultChecked /> Resolved: the complaint was right, and this was done
                    </label>
                    <label>
                      <input type="radio" name="outcome" value="rejected" /> Not upheld: say why
                    </label>
                  </fieldset>
                  <label className="field">
                    <span>What was decided (they see this in the app; notes stay with staff)</span>
                    <textarea name="resolution" className="textarea" required minLength={10} maxLength={2000} placeholder="For example: the car was 40 minutes late. We refunded ₹100 and spoke to the driver." />
                  </label>
                </ActionForm>
              </details>
              <details className="panel">
                <summary>Add a note for colleagues</summary>
                <ActionForm action={noteComplaintAction} hidden={{ id: c.id }} submit="Add note">
                  <label className="field">
                    <span>Note (only staff see it)</span>
                    <textarea name="note" className="textarea" required minLength={3} maxLength={1000} placeholder="For example: called the driver, no answer; trying again at 4." />
                  </label>
                </ActionForm>
              </details>
            </div>
          )}

          <section aria-labelledby="steps-heading">
            <h2 id="steps-heading">Steps so far</h2>
            <ol className="steps">
              {c.events.map((e, i) => (
                <li className="list-row" key={`${e.at}-${i}`}>
                  <div>
                    <div>{e.to_status === null ? 'Note' : STEP[e.to_status]}</div>
                    {e.note !== null && <div className="muted">“{e.note}”</div>}
                  </div>
                  <div className="muted num" style={{ textAlign: 'right' }}>
                    <div>{dateTime(e.at)}</div>
                    <div>{e.who}</div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="case-side" aria-label="Who and which trip">
          <dl className="kv">
            <div>
              <dt>{c.raised_by_driver ? 'From the driver' : 'From'}</dt>
              <dd>
                {c.raised_by_name ?? 'Name not given'}
                {c.raised_by_phone !== null && (
                  <a className="text-link num block" href={`tel:+${c.raised_by_phone}`}>
                    {formatIndianMobile(c.raised_by_phone)}
                  </a>
                )}
              </dd>
            </div>
            {c.booking_id !== null && (
              <div>
                <dt>Booking</dt>
                <dd>
                  <Link className="text-link mono" href={`/bookings/${c.booking_id}`}>
                    {c.booking_code}
                  </Link>
                </dd>
              </div>
            )}
            {c.trip_id !== null && (
              <div>
                <dt>Trip</dt>
                <dd>
                  <Link className="text-link" href={`/trips/${c.trip_id}`}>
                    {c.trip_label}
                  </Link>
                  {c.trip_departure_at !== null && <div className="muted">{dateTime(c.trip_departure_at)}</div>}
                </dd>
              </div>
            )}
            {c.driver_id !== null && !c.raised_by_driver && (
              <div>
                <dt>Driver</dt>
                <dd>
                  {c.driver_name}
                  {c.driver_phone !== null && (
                    <a className="text-link num block" href={`tel:+${c.driver_phone}`}>
                      {formatIndianMobile(c.driver_phone)}
                    </a>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </aside>
      </div>
    </>
  );
}
