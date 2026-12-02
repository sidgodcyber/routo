import { formatIndianMobile } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORY_LABEL, STATUS_PILL, type QueuedComplaint, deadline, fetchComplaintQueue } from '../../../lib/complaints.ts';
import { dateTime } from '../../../lib/format.ts';
import { requireAdmin } from '../../../lib/session.ts';

export const metadata: Metadata = { title: 'Complaints' };

/** Open complaints by deadline, the late ones first (D24, D84); or the ones closed lately. */
export default async function ComplaintsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { client } = await requireAdmin();
  const closed = (await searchParams).tab === 'closed';
  const rows = await fetchComplaintQueue(client, closed);
  const now = new Date();
  const late = closed ? 0 : rows.filter((r) => deadline(r.respondBy, now).late).length;
  const untaken = closed ? 0 : rows.filter((r) => r.status === 'open').length;

  const finding = closed
    ? `The last ${rows.length === 1 ? 'complaint' : `${rows.length} complaints`} closed.`
    : rows.length === 0
      ? 'No complaint is open.'
      : `${rows.length} open. ${late === 0 ? 'None is late' : `${late} past the deadline`}, ${untaken === 0 ? 'every one has someone on it' : `${untaken} not taken by anyone`}.`;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Complaints</h1>
          <p className="sub">{finding}</p>
        </div>
        <Link className="btn" href="/complaints/new">
          Write down a complaint
        </Link>
      </div>

      <nav className="tabs" aria-label="Complaints">
        <Link href="/complaints" aria-current={closed ? undefined : 'page'}>
          Open
        </Link>
        <Link href="/complaints?tab=closed" aria-current={closed ? 'page' : undefined}>
          Closed
        </Link>
      </nav>

      {rows.length === 0 ? (
        <p className="empty-frame">{closed ? 'No complaint has been closed yet.' : 'Nothing to answer. Complaints from the apps and the ones you write down appear here.'}</p>
      ) : (
        <ComplaintTable rows={rows} closed={closed} now={now} />
      )}
    </>
  );
}

function ComplaintTable({ rows, closed, now }: { rows: QueuedComplaint[]; closed: boolean; now: Date }) {
  return (
    <table className="queue">
      <caption className="visually-hidden">{closed ? 'Complaints closed lately, newest first' : 'Open complaints, the nearest deadline first'}</caption>
      <thead>
        <tr>
          <th scope="col" style={{ width: '40%' }}>
            Complaint
          </th>
          <th scope="col">From</th>
          <th scope="col" className="hide-phone">
            Status
          </th>
          <th scope="col" className="num">
            {closed ? 'Closed' : 'Deadline'}
          </th>
          <th scope="col">
            <span className="visually-hidden">Action</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => {
          const due = deadline(c.respondBy, now);
          const pill = STATUS_PILL[c.status];
          return (
            <tr key={c.id}>
              <td>
                <div className="name">{CATEGORY_LABEL[c.category]}</div>
                <div className="line2 clamp">{c.summary}</div>
              </td>
              <td className="phone-line2">
                <div>
                  {c.raisedByName ?? 'Name not given'}
                  {c.raisedByDriver && <span className="muted"> · driver</span>}
                </div>
                <div className="line2 num">
                  {c.raisedByPhone === null ? '—' : formatIndianMobile(c.raisedByPhone)}
                  {c.bookingCode !== null && <> · {c.bookingCode}</>}
                </div>
              </td>
              <td className="hide-phone">
                <span className={pill.className}>{pill.label}</span>
                {c.assignedToName !== null && <div className="line2">{c.assignedToName}</div>}
              </td>
              <td className="num phone-wait">
                {closed ? (
                  c.resolvedAt === null ? '—' : dateTime(c.resolvedAt)
                ) : (
                  <span className={due.late ? 'late' : due.soon ? 'soon' : undefined}>{due.text}</span>
                )}
              </td>
              <td>
                <Link className="text-link" href={`/complaints/${c.id}`}>
                  Open<span className="visually-hidden"> the complaint about {CATEGORY_LABEL[c.category].toLowerCase()}</span>
                </Link>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
