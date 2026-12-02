import type { Metadata } from 'next';
import Link from 'next/link';
import { waitingFor } from '../../lib/format.ts';
import { TRIP_STATUS_LABEL, attentionList, fetchOverview } from '../../lib/overview.ts';
import { requireAdmin } from '../../lib/session.ts';

export const metadata: Metadata = { title: 'Overview' };

const TODAY_ORDER = ['in_progress', 'booking_closed', 'scheduled', 'completed', 'cancelled'] as const;

/** What needs a person now, most urgent first, and how today's trips stand (D83). */
export default async function OverviewPage() {
  const { client } = await requireAdmin();
  const o = await fetchOverview(client);
  const now = new Date();
  const items = attentionList(o, (since) => waitingFor(since, now));
  const urgent = items.filter((i) => i.count > 0);
  const tripsToday = TODAY_ORDER.reduce((sum, s) => sum + (o.trips_today[s] ?? 0), 0);

  const finding =
    o.sos_open > 0
      ? `${o.sos_open === 1 ? 'An SOS is' : `${o.sos_open} SOS alerts are`} open. Start there.`
      : urgent.length === 0
        ? 'Nothing is waiting for anyone.'
        : `${urgent[0]!.label}: ${urgent[0]!.count}. ${urgent.length > 1 ? `${urgent.length - 1} more ${urgent.length === 2 ? 'list has' : 'lists have'} work waiting.` : ''}`;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Overview</h1>
          <p className="sub">{finding}</p>
        </div>
      </div>

      {!o.oncall_set && (
        <p className="notice">
          No on-call number is set, so a new SOS texts nobody. <Link className="text-link" href="/settings#on-call">Set the on-call number</Link>
        </p>
      )}
      {o.oncall_set && !o.backup_set && (
        <p className="notice">
          No backup number is set: if nobody picks up an SOS in time, nobody else is texted. <Link className="text-link" href="/settings#on-call">Add a backup</Link>
        </p>
      )}

      <div className="overview">
        <section aria-labelledby="attention-heading">
          <h2 id="attention-heading">Needs someone now</h2>
          <ol className="attention">
            {items.map((item) => (
              <li key={item.key} className={item.count > 0 ? `attention-row ${item.tone}` : 'attention-row'}>
                <span className="attention-count num">{item.count}</span>
                <div>
                  <Link className="attention-label" href={item.href}>
                    {item.label}
                  </Link>
                  <div className="muted">{item.detail}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="today-heading">
          <h2 id="today-heading">Today</h2>
          {tripsToday === 0 ? (
            <p className="empty-frame">No trip leaves today.</p>
          ) : (
            <>
              <dl className="tally">
                {TODAY_ORDER.filter((s) => (o.trips_today[s] ?? 0) > 0).map((s) => (
                  <div key={s}>
                    <dt>{TRIP_STATUS_LABEL[s]}</dt>
                    <dd className="num">{o.trips_today[s]}</dd>
                  </div>
                ))}
              </dl>
              <p className="muted">
                {tripsToday} {tripsToday === 1 ? 'trip leaves' : 'trips leave'} today, with {o.seats_today} paid {o.seats_today === 1 ? 'seat' : 'seats'}.{' '}
                <Link className="text-link" href="/trips">
                  See the trips
                </Link>
              </p>
            </>
          )}
        </section>
      </div>
    </>
  );
}
