import { formatIndianMobile } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRefresh, SosButtons } from '../../../components/sos-forms.tsx';
import { dateTime } from '../../../lib/format.ts';
import { indiaTime } from '@routo/shared';
import { fetchAlertContacts } from '../../../lib/settings.ts';
import { type SosAlert, describeText, fetchSosAlerts, fetchSosTexts, mapLink } from '../../../lib/sos.ts';
import { requireAdmin } from '../../../lib/session.ts';
import { acknowledgeSosAction, resolveSosAction } from './actions.ts';

export const metadata: Metadata = { title: 'SOS' };

/** Seconds between automatic refreshes of this page. */
const REFRESH_MS = 10_000;

const STATUS: Record<SosAlert['status'], { label: string; className: string }> = {
  open: { label: 'Open', className: 'pill neg' },
  acknowledged: { label: 'Someone is on it', className: 'pill warn' },
  resolved: { label: 'Resolved', className: 'pill pos' },
};

const phone = (p: string | null) => (p === null ? null : formatIndianMobile(p));

/** Passengers' SOS alerts (D81): open ones first, with who, where, which trip, and the people to call. */
export default async function SosPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const { client } = await requireAdmin();
  const { all } = await searchParams;
  const showAll = all === '1';
  const [alerts, contacts] = await Promise.all([fetchSosAlerts(client, showAll), fetchAlertContacts(client)]);
  const texts = await fetchSosTexts(client, alerts.map((a) => a.id));
  const open = alerts.filter((a) => a.status === 'open').length;

  return (
    <>
      <AutoRefresh everyMs={REFRESH_MS} />
      <div className="title-row">
        <div>
          <h1>SOS</h1>
          <p className="sub">
            {open === 0 ? 'No open alert.' : `${open === 1 ? '1 alert' : `${open} alerts`} nobody has picked up yet. Call the passenger first.`}
          </p>
        </div>
        <Link className="text-link" href={showAll ? '/sos' : '/sos?all=1'}>
          {showAll ? 'Hide resolved' : 'Show resolved too'}
        </Link>
      </div>

      {contacts.oncallPhone === null && (
        <p className="notice">
          No on-call number is set, so a new SOS texts nobody. <Link className="text-link" href="/settings#on-call">Set the on-call number</Link>
        </p>
      )}

      {alerts.length === 0 ? (
        <p className="empty-frame">{showAll ? 'No SOS has been raised.' : 'Nothing needs attention.'}</p>
      ) : (
        <ol className="sos-list">
          {alerts.map((a) => {
            const pill = STATUS[a.status];
            return (
              <li key={a.id} className={a.status === 'open' ? 'sos-item open' : 'sos-item'}>
                <div className="sos-head">
                  <span className={pill.className}>{pill.label}</span>
                  <span className="muted num">{dateTime(a.createdAt)}</span>
                </div>
                <div className="sos-grid">
                  <div>
                    <div className="muted">Passenger</div>
                    <div className="name">{a.raisedByName ?? 'Name not given'}</div>
                    {phone(a.raisedByPhone) !== null && (
                      <a className="text-link num" href={`tel:${a.raisedByPhone}`}>
                        {phone(a.raisedByPhone)}
                      </a>
                    )}
                    {a.message !== null && <p>&ldquo;{a.message}&rdquo;</p>}
                  </div>
                  <div>
                    <div className="muted">Where</div>
                    {a.lat !== null && a.lng !== null ? (
                      <a className="text-link num" href={mapLink(a.lat, a.lng)} target="_blank" rel="noreferrer noopener">
                        {a.lat.toFixed(5)}, {a.lng.toFixed(5)}
                      </a>
                    ) : (
                      <div>Location not sent</div>
                    )}
                  </div>
                  <div>
                    <div className="muted">Trip</div>
                    {a.tripLabel === null ? (
                      <div>Not on a trip</div>
                    ) : (
                      <>
                        <div>{a.tripLabel}</div>
                        <div className="mono">{a.vehicle}</div>
                        <div>
                          Driver {a.driverName}
                          {phone(a.driverPhone) !== null && (
                            <>
                              {' · '}
                              <a className="text-link num" href={`tel:${a.driverPhone}`}>
                                {phone(a.driverPhone)}
                              </a>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
                {(texts.get(a.id) ?? []).length > 0 && (
                  <ul className="sos-texts" aria-label="Texts to staff">
                    {(texts.get(a.id) ?? []).map((t) => {
                      const line = describeText(t, (iso) => indiaTime(new Date(iso)));
                      return (
                        <li key={t.purpose} className={line.ok ? 'muted' : 'text-problem'}>
                          {line.text}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {a.status === 'resolved' ? (
                  <p className="muted">Resolved {a.resolvedAt === null ? '' : dateTime(a.resolvedAt)}: {a.resolutionNote}</p>
                ) : (
                  <SosButtons id={a.id} canAcknowledge={a.status === 'open'} acknowledge={acknowledgeSosAction} resolve={resolveSosAction} />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
