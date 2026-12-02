import { formatINR, formatIndianMobile } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { dateTime } from '../../../lib/format.ts';
import { BOOKING_PILL, searchBookings } from '../../../lib/lookup.ts';
import { requireAdmin } from '../../../lib/session.ts';

export const metadata: Metadata = { title: 'Bookings' };

/** Find a booking from what a caller can tell you: its code, their phone number, or the car's number plate (D86). */
export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireAdmin();
  const q = ((await searchParams).q ?? '').trim().slice(0, 40);
  const found = q.length >= 4 ? await searchBookings(client, q) : [];

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Bookings</h1>
          <p className="sub">
            {q === ''
              ? 'Search by booking code, phone number or number plate.'
              : q.length < 4
                ? 'Type at least 4 characters.'
                : found.length === 0
                  ? `Nothing found for “${q}”.`
                  : `${found.length === 50 ? 'The latest 50' : found.length} ${found.length === 1 ? 'booking' : 'bookings'} for “${q}”, latest trip first.`}
          </p>
        </div>
      </div>

      <form className="search" role="search" action="/bookings">
        <label className="visually-hidden" htmlFor="q">
          Booking code, phone number or number plate
        </label>
        <input id="q" name="q" className="input" defaultValue={q} placeholder="RTAB12CD, 98765 43210 or UK04AB1234" autoComplete="off" autoFocus />
        <button type="submit" className="btn primary">
          Search
        </button>
      </form>

      {found.length > 0 && (
        <table className="queue">
          <caption className="visually-hidden">Bookings found</caption>
          <thead>
            <tr>
              <th scope="col">Booking</th>
              <th scope="col">Passenger</th>
              <th scope="col" className="hide-phone">
                Trip
              </th>
              <th scope="col" className="num">
                Paid
              </th>
              <th scope="col">
                <span className="visually-hidden">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {found.map((b) => {
              const pill = BOOKING_PILL[b.status];
              return (
                <tr key={b.id}>
                  <td>
                    <div className="name mono">{b.code}</div>
                    <div className="line2">
                      <span className={pill.className}>{pill.label}</span>
                    </div>
                  </td>
                  <td className="phone-line2">
                    <div>{b.passengerName ?? 'Name not given'}</div>
                    <div className="line2 num">{b.passengerPhone === null ? '—' : formatIndianMobile(b.passengerPhone)}</div>
                  </td>
                  <td className="hide-phone">
                    <div>{b.tripLabel}</div>
                    <div className="line2 num">
                      {dateTime(b.departureAt)} · {b.seats} {b.seats === 1 ? 'seat' : 'seats'}
                    </div>
                  </td>
                  <td className="num phone-wait">{formatINR(b.totalPaise)}</td>
                  <td>
                    <Link className="text-link" href={`/bookings/${b.id}`}>
                      Open<span className="visually-hidden"> booking {b.code}</span>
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
