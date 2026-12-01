import { type ChecklistItem, formatIndianMobile, formatRegistration } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { type QueueDriver, type QueueVehicle, type RecentDecision, fetchRecentDecisions, fetchReviewQueue } from '../../../lib/kyc-review.ts';
import { dateTime, waitingFor } from '../../../lib/format.ts';
import { requireAdmin } from '../../../lib/session.ts';

export const metadata: Metadata = { title: 'KYC review' };

type Tab = 'drivers' | 'vehicles';

/** One status mark per row: whether everything needed is uploaded. */
function uploads(items: readonly ChecklistItem[]) {
  const missing = items.filter((i) => i.state === 'missing' || i.state === 'rejected' || i.state === 'expired').length;
  return missing === 0
    ? { label: `All ${items.length} uploaded`, className: 'pill' }
    : { label: `${missing} of ${items.length} missing`, className: 'pill warn' };
}

/**
 * Who has waited longest for a review? The queue, oldest first, with the
 * finding (how many are waiting, and the longest wait) under the title.
 */
export default async function ReviewQueue({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { client } = await requireAdmin();
  const { tab: rawTab } = await searchParams;
  const tab: Tab = rawTab === 'vehicles' ? 'vehicles' : 'drivers';
  // "Decided recently" follows the tab: driver decisions beside drivers, vehicle decisions beside vehicles.
  const [queue, recent] = await Promise.all([fetchReviewQueue(client), fetchRecentDecisions(client, tab === 'drivers' ? 'driver' : 'vehicle')]);
  const now = new Date();

  const oldest = [
    ...queue.drivers.map((d) => ({ name: d.name, since: d.submittedAt })),
    ...queue.vehicles.map((v) => ({ name: formatRegistration(v.registration), since: v.createdAt })),
  ]
    .filter((x): x is { name: string; since: string } => x.since !== null)
    .sort((a, b) => a.since.localeCompare(b.since))[0];

  const finding =
    oldest === undefined
      ? 'Nothing is waiting for review.'
      : `${plural(queue.drivers.length, 'driver')} and ${plural(queue.vehicles.length, 'vehicle')} waiting. ${oldest.name} has waited longest, ${waitingFor(oldest.since, now)}.`;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>KYC review</h1>
          <p className="sub">{finding}</p>
        </div>
      </div>

      <nav className="tabs" aria-label="Queues">
        <Link href="/kyc" aria-current={tab === 'drivers' ? 'page' : undefined}>
          Drivers <span className="num">{queue.drivers.length}</span>
        </Link>
        <Link href="/kyc?tab=vehicles" aria-current={tab === 'vehicles' ? 'page' : undefined}>
          Vehicles <span className="num">{queue.vehicles.length}</span>
        </Link>
      </nav>

      <div className="queue-layout">
        <section aria-label={tab === 'drivers' ? 'Drivers waiting' : 'Vehicles waiting'}>
          {tab === 'drivers' ? <DriverTable rows={queue.drivers} now={now} /> : <VehicleTable rows={queue.vehicles} now={now} />}
        </section>
        <Recent rows={recent} kind={tab} />
      </div>
    </>
  );
}

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function DriverTable({ rows, now }: { rows: QueueDriver[]; now: Date }) {
  if (rows.length === 0) {
    return <p className="empty-frame">No driver has sent their documents for review.</p>;
  }
  return (
    <>
      <table className="queue">
        <caption className="visually-hidden">Drivers waiting for review, oldest first</caption>
        <thead>
          <tr>
            <th scope="col" style={{ width: '38%' }}>
              Driver
            </th>
            <th scope="col">Documents</th>
            <th scope="col" className="num hide-phone">
              Sent for review
            </th>
            <th scope="col" className="num">
              Waiting
            </th>
            <th scope="col">
              <span className="visually-hidden">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            const status = uploads(d.documents);
            return (
              <tr key={d.userId}>
                <td>
                  <div className="name">{d.name}</div>
                  <div className="line2 num">{d.phone === null ? '—' : formatIndianMobile(d.phone)}</div>
                </td>
                <td className="phone-line2">
                  <span className={status.className}>{status.label}</span>
                </td>
                <td className="hide-phone num">{d.submittedAt === null ? '—' : dateTime(d.submittedAt)}</td>
                <td className="num phone-wait">{d.submittedAt === null ? '—' : waitingFor(d.submittedAt, now)}</td>
                <td>
                  <Link className="text-link" href={`/kyc/drivers/${d.userId}`}>
                    Review<span className="visually-hidden"> {d.name}</span>
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="queue-total">
        {plural(rows.length, 'driver')} waiting, oldest first.
      </p>
    </>
  );
}

function VehicleTable({ rows, now }: { rows: QueueVehicle[]; now: Date }) {
  if (rows.length === 0) {
    return <p className="empty-frame">No vehicle is waiting for review.</p>;
  }
  return (
    <>
      <table className="queue">
        <caption className="visually-hidden">Vehicles waiting for review, oldest first</caption>
        <thead>
          <tr>
            <th scope="col" style={{ width: '24%' }}>
              Registration
            </th>
            <th scope="col">Driver</th>
            <th scope="col">Papers</th>
            <th scope="col" className="num">
              Waiting
            </th>
            <th scope="col">
              <span className="visually-hidden">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((v) => {
            const status = uploads(v.documents);
            return (
              <tr key={v.id}>
                <td>
                  <div className="name mono">{formatRegistration(v.registration)}</div>
                  <div className="line2">{v.model}</div>
                </td>
                <td className="phone-line2">
                  {v.driverName}
                  {v.driverStatus !== 'approved' && <span className="muted"> · driver not approved yet</span>}
                </td>
                <td className="phone-line2">
                  <span className={status.className}>{status.label}</span>
                </td>
                <td className="num phone-wait">{waitingFor(v.createdAt, now)}</td>
                <td>
                  <Link className="text-link" href={`/kyc/vehicles/${v.id}`}>
                    Review<span className="visually-hidden"> {formatRegistration(v.registration)}</span>
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="queue-total">
        {plural(rows.length, 'vehicle')} waiting, oldest first.
      </p>
    </>
  );
}

const DECISION_PILL: Record<RecentDecision['decision'], { label: string; className: string }> = {
  approved: { label: 'Approved', className: 'pill pos' },
  rejected: { label: 'Sent back', className: 'pill neg' },
  suspended: { label: 'On hold', className: 'pill neg' },
};

/** What colleagues decided last, so two reviewers do not wonder whether something was done. */
function Recent({ rows, kind }: { rows: RecentDecision[]; kind: Tab }) {
  return (
    <section className="recent" aria-labelledby="recent-heading">
      <h2 id="recent-heading">Decided recently</h2>
      {rows.length === 0 ? (
        <p className="empty-frame">{kind === 'drivers' ? 'No driver decisions yet.' : 'No vehicle decisions yet.'}</p>
      ) : (
        <ol>
          {rows.map((r) => {
            const pill = DECISION_PILL[r.decision];
            return (
              <li className="list-row" key={`${r.kind}-${r.id}-${r.at}`}>
                <div>
                  <Link className={r.kind === 'vehicle' ? 'text-link mono' : 'text-link'} href={`/kyc/${r.kind}s/${r.id}`}>
                    {r.kind === 'vehicle' ? formatRegistration(r.name) : r.name}
                  </Link>
                  <div className="muted num">{dateTime(r.at)}</div>
                  {r.note !== null && <div className="muted">“{r.note}”</div>}
                </div>
                <span className={pill.className}>{pill.label}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
