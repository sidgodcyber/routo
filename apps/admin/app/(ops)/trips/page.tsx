import { addDays, formatDayLabel, formatIndianMobile, formatRegistration, indiaTime, indiaToday } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { waitingFor } from '../../../lib/format.ts';
import { TRIP_PILL, fetchTripsOnDay } from '../../../lib/lookup.ts';
import { requireAdmin } from '../../../lib/session.ts';

export const metadata: Metadata = { title: 'Trips' };

/** Trips leaving on one day, in India's time, with how full each is and whether its position is coming in (D86). */
export default async function TripsPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { client } = await requireAdmin();
  const raw = (await searchParams).day ?? '';
  const today = indiaToday();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : today;
  const trips = await fetchTripsOnDay(client, day);
  const now = new Date();
  const seats = trips.reduce((sum, t) => sum + t.seatsBooked, 0);
  const running = trips.filter((t) => t.status === 'in_progress').length;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Trips</h1>
          <p className="sub">
            {trips.length === 0
              ? `No trip leaves on ${formatDayLabel(day)}.`
              : `${trips.length} ${trips.length === 1 ? 'trip leaves' : 'trips leave'} on ${formatDayLabel(day)}, with ${seats} paid ${seats === 1 ? 'seat' : 'seats'}${running > 0 ? `; ${running} on the road` : ''}.`}
          </p>
        </div>
      </div>

      <nav className="day-picker" aria-label="Day">
        <Link className="btn" href={`/trips?day=${addDays(day, -1)}`}>
          <span aria-hidden="true">←</span> Day before
        </Link>
        <form action="/trips" className="day-form">
          <label className="visually-hidden" htmlFor="day">
            Day
          </label>
          <input id="day" type="date" name="day" className="input" defaultValue={day} />
          <button type="submit" className="btn">
            Show
          </button>
        </form>
        <Link className="btn" href={`/trips?day=${addDays(day, 1)}`}>
          Day after <span aria-hidden="true">→</span>
        </Link>
        {day !== today && (
          <Link className="text-link" href="/trips">
            Today
          </Link>
        )}
      </nav>

      {trips.length > 0 && (
        <table className="queue">
          <caption className="visually-hidden">Trips leaving on {formatDayLabel(day)}, earliest first</caption>
          <thead>
            <tr>
              <th scope="col">Leaves</th>
              <th scope="col">Trip</th>
              <th scope="col" className="hide-phone">
                Driver
              </th>
              <th scope="col" className="num">
                Seats
              </th>
              <th scope="col">
                <span className="visually-hidden">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {trips.map((t) => {
              const pill = TRIP_PILL[t.status] ?? { label: t.status, className: 'pill' };
              const quiet = t.status === 'in_progress' && (t.lastPositionAt === null || now.getTime() - new Date(t.lastPositionAt).getTime() > 10 * 60_000);
              return (
                <tr key={t.id}>
                  <td>
                    <div className="name num">{indiaTime(new Date(t.departureAt))}</div>
                    <div className="line2">
                      <span className={pill.className}>{pill.label}</span>
                    </div>
                  </td>
                  <td className="phone-line2">
                    <div>{t.label}</div>
                    <div className="line2">
                      <span className="mono">{formatRegistration(t.registration)}</span>
                      {quiet && <span className="late"> · no position for {t.lastPositionAt === null ? 'the whole trip' : waitingFor(t.lastPositionAt, now)}</span>}
                    </div>
                  </td>
                  <td className="hide-phone">
                    <div>{t.driverName}</div>
                    <div className="line2 num">{t.driverPhone === null ? '—' : formatIndianMobile(t.driverPhone)}</div>
                  </td>
                  <td className="num phone-wait">
                    {t.seatsBooked} of {t.seatsTotal}
                  </td>
                  <td>
                    <Link className="text-link" href={`/trips/${t.id}`}>
                      Open<span className="visually-hidden"> the {indiaTime(new Date(t.departureAt))} trip</span>
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
