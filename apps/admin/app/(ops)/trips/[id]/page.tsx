import { formatINR, formatIndianMobile, formatRegistration, indiaDate, indiaTime } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CATEGORY_LABEL } from '../../../../lib/complaints.ts';
import { dateTime, waitingFor } from '../../../../lib/format.ts';
import { BOOKING_PILL, TRIP_PILL, fetchTrip, selfieUrl } from '../../../../lib/lookup.ts';
import { requireAdmin } from '../../../../lib/session.ts';
import { mapLink } from '../../../../lib/sos.ts';

export const metadata: Metadata = { title: 'Trip' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const MATCH: Record<string, string> = {
  not_checked: 'Not compared with the KYC photo (face matching is not built yet)',
  matched: 'Matches the KYC photo',
  mismatch: 'Does not match the KYC photo',
};

/** One trip: who drives what, the stops, the passengers, the selfie and the last position (D86). */
export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { client } = await requireAdmin();
  const t = UUID.test(id) ? await fetchTrip(client, id) : null;
  if (t === null) notFound();

  const selfie = t.selfie_path === null ? null : await selfieUrl(client, t.selfie_path);
  const pill = TRIP_PILL[t.status] ?? { label: t.status, className: 'pill' };
  const paid = t.bookings.filter((b) => b.status === 'confirmed' || b.status === 'completed');

  return (
    <>
      <div className="crumbs">
        <Link href={`/trips?day=${indiaDate(new Date(t.departure_at))}`}>Trips</Link>
        <span className="muted" aria-hidden="true">
          /
        </span>
        <h1>
          {t.label}, {dateTime(t.departure_at)}
        </h1>
        <span className={pill.className}>{pill.label}</span>
      </div>
      <p className="facts" style={{ marginBottom: 20 }}>
        <span>
          {t.driver_name}
          {t.driver_phone !== null && (
            <>
              {' · '}
              <a className="text-link num" href={`tel:+${t.driver_phone}`}>
                {formatIndianMobile(t.driver_phone)}
              </a>
            </>
          )}
        </span>
        <span>
          <span className="mono">{formatRegistration(t.registration)}</span>, {t.vehicle}
        </span>
        {t.started_at !== null && <span>Started {dateTime(t.started_at)}</span>}
        {t.ended_at !== null && <span>Ended {dateTime(t.ended_at)}</span>}
      </p>

      {t.status === 'cancelled' && (
        <p className="notice">
          Cancelled {t.cancelled_at === null ? '' : dateTime(t.cancelled_at)}
          {t.cancel_reason === null ? '.' : `: ${t.cancel_reason}`}
        </p>
      )}

      <div className="case">
        <div className="case-main">
          <section aria-labelledby="passengers-heading">
            <h2 id="passengers-heading">
              Passengers <span className="muted num">{paid.length === 0 ? '' : `${paid.length} ${paid.length === 1 ? 'booking' : 'bookings'}`}</span>
            </h2>
            {t.bookings.length === 0 ? (
              <p className="empty-frame">Nobody has paid for a seat.</p>
            ) : (
              <table className="queue compact">
                <thead>
                  <tr>
                    <th scope="col">Booking</th>
                    <th scope="col">Passenger</th>
                    <th scope="col">Seats</th>
                    <th scope="col" className="num">
                      Paid
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {t.bookings.map((b) => {
                    const bp = BOOKING_PILL[b.status];
                    return (
                      <tr key={b.id}>
                        <td>
                          <Link className="text-link mono" href={`/bookings/${b.id}`}>
                            {b.code}
                          </Link>
                          {b.status === 'cancelled' && (
                            <div className="line2">
                              <span className={bp.className}>{bp.label}</span>
                            </div>
                          )}
                        </td>
                        <td>
                          <div>{b.passenger_name ?? 'Name not given'}</div>
                          <div className="line2 num">{b.passenger_phone === null ? '—' : formatIndianMobile(b.passenger_phone)}</div>
                        </td>
                        <td className="mono">{b.seats ?? '—'}</td>
                        <td className="num">{formatINR(b.total_paise)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="stops-heading">
            <h2 id="stops-heading">Stops</h2>
            <ol className="stops">
              {t.stops.map((s) => (
                <li key={`${s.kind}-${s.hub}`}>
                  <span className="num">{indiaTime(new Date(s.at))}</span>
                  <span className={s.kind === 'pickup' ? 'stop-dot' : 'stop-dot drop'} aria-hidden="true" />
                  <span>{s.hub}</span>
                  <span className="muted">{s.kind === 'pickup' ? 'Pickup' : 'Drop'}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="case-side" aria-label="Selfie, position and alerts">
          <section aria-labelledby="selfie-heading">
            <h2 id="selfie-heading">Start selfie</h2>
            {t.selfie_path === null ? (
              <p className="empty-frame">{t.started_at === null ? 'Taken when the driver starts the trip.' : 'No selfie was recorded.'}</p>
            ) : selfie === null ? (
              <p className="empty-frame">The selfie could not be loaded. Reload the page.</p>
            ) : (
              <figure className="selfie">
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed URL that lasts a minute */}
                <img src={selfie} alt={`Selfie ${t.driver_name} took when starting the trip`} />
                <figcaption className="muted">
                  {t.selfie_at === null ? '' : dateTime(t.selfie_at)}. {MATCH[t.selfie_match ?? 'not_checked']}.
                </figcaption>
              </figure>
            )}
          </section>

          <dl className="kv">
            <div>
              <dt>Last position</dt>
              <dd>
                {t.position === null ? (
                  'None sent'
                ) : (
                  <>
                    <a className="text-link num" href={mapLink(t.position.lat, t.position.lng)} target="_blank" rel="noreferrer noopener">
                      {t.position.lat.toFixed(5)}, {t.position.lng.toFixed(5)}
                    </a>
                    <div className="muted">
                      {waitingFor(t.position.at)} ago, {t.positions} {t.positions === 1 ? 'point' : 'points'} in all
                    </div>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>Bookings closed</dt>
              <dd className="num">{dateTime(t.booking_closes_at)}</dd>
            </div>
            <div>
              <dt>SOS</dt>
              <dd>
                {t.sos.length === 0
                  ? 'None'
                  : t.sos.map((a) => (
                      <Link key={a.id} className="text-link block" href="/sos?all=1">
                        {dateTime(a.created_at)} ({a.status})
                      </Link>
                    ))}
              </dd>
            </div>
            <div>
              <dt>Complaints</dt>
              <dd>
                {t.complaints.length === 0
                  ? 'None'
                  : t.complaints.map((c) => (
                      <Link key={c.id} className="text-link block" href={`/complaints/${c.id}`}>
                        {CATEGORY_LABEL[c.category as keyof typeof CATEGORY_LABEL] ?? 'Complaint'}, {dateTime(c.created_at)}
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
