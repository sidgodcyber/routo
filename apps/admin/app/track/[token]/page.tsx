import { BRAND, formatDayLabel, formatRegistration, indiaDate, indiaTime } from '@routo/shared';
import type { Metadata } from 'next';
import { RouteMark } from '../../../components/route-mark.tsx';
import { TrackMap } from '../../../components/track-map.tsx';
import { fetchSharedTrip } from '../../../lib/track.ts';

export const metadata: Metadata = { title: `Follow a ${BRAND.name} ride`, robots: { index: false, follow: false } };

/**
 * The page a passenger sends to family (D80): where the car is, which car it
 * is, and the passenger's stops. No account is needed; the link's token is
 * the key, and the page shows nothing about other passengers.
 */
export default async function TrackPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const trip = await fetchSharedTrip(token);

  return (
    <main className="track">
      <header className="track-brand">
        <RouteMark />
        <span>{BRAND.name}</span>
      </header>
      {trip === null ? (
        <section className="track-sheet">
          <h1>This link has expired</h1>
          <p className="muted">Tracking links stop working two hours after the trip ends, or when the passenger turns them off. Ask them for a new one.</p>
        </section>
      ) : (
        <section className="track-sheet">
          <div>
            <h1>
              {trip.origin} to {trip.destination}
            </h1>
            <p className="muted">
              {formatDayLabel(indiaDate(new Date(trip.departure_at)))} · driver {trip.driver_name}
            </p>
          </div>
          <TrackMap token={token} initial={trip} />
          <dl className="track-facts">
            <div>
              <dt>The car</dt>
              <dd>
                <span className="mono track-plate">{formatRegistration(trip.vehicle.registration)}</span>
                <span className="muted">
                  {[`${trip.vehicle.make} ${trip.vehicle.model}`, trip.vehicle.color].filter(Boolean).join(', ')}
                </span>
              </dd>
            </div>
            <div>
              <dt>Gets on</dt>
              <dd>
                {trip.pickup.hub}
                <span className="muted num">{indiaTime(new Date(trip.pickup.at))}</span>
              </dd>
            </div>
            <div>
              <dt>Gets off</dt>
              <dd>
                {trip.drop.hub}
                <span className="muted num">around {indiaTime(new Date(trip.drop.at))}</span>
              </dd>
            </div>
          </dl>
          <p className="muted track-note">
            In an emergency call <a href="tel:112">112</a>. Times are planned times in India; the car&rsquo;s position updates every few seconds while
            the trip runs.
          </p>
        </section>
      )}
    </main>
  );
}
