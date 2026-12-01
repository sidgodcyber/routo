/**
 * Holding seats in Routo: who sits in each chosen seat, the countdown while
 * the seats are held, and how a booking's state is described. The database
 * makes the hold (public.hold_seats) and checks everything again.
 */
import type { BookingStatus, Gender } from './enums.ts';
import type { MapSeat } from './seat-map.ts';

/** One chosen seat's passenger, as typed into the form. */
export interface PassengerInput {
  seatId: string;
  name: string;
  gender: Gender | undefined;
  womenOnlyNeighbours: boolean;
}

/** One element of hold_seats()'s p_passengers. */
export interface HoldPassenger {
  seat_id: string;
  name: string;
  gender: Gender;
  women_only_adjacent: boolean;
}

export type PassengerErrors = Partial<Record<'name' | 'gender' | 'womenOnlyNeighbours', string>>;

/** The form for the first seat starts with the account holder's own details. */
export function passengerInputs(seats: readonly MapSeat[], you: { full_name: string | null; gender: Gender | null }): PassengerInput[] {
  return seats.map((seat, i) => ({
    seatId: seat.seat_id,
    name: i === 0 ? (you.full_name ?? '') : '',
    gender: i === 0 ? (you.gender ?? undefined) : undefined,
    womenOnlyNeighbours: false,
  }));
}

export function parsePassengers(
  inputs: readonly PassengerInput[],
  seats: readonly MapSeat[],
): { ok: true; passengers: HoldPassenger[] } | { ok: false; errors: PassengerErrors[] } {
  const errors = inputs.map((p): PassengerErrors => {
    const e: PassengerErrors = {};
    const name = p.name.trim().replace(/\s+/g, ' ');
    if (name.length < 2) e.name = 'Enter the passenger’s name';
    else if (name.length > 80) e.name = 'Keep the name under 80 letters';
    if (p.gender === undefined) e.gender = 'Choose one';
    const seat = seats.find((s) => s.seat_id === p.seatId);
    if (p.womenOnlyNeighbours && p.gender !== undefined && p.gender !== 'female') {
      e.womenOnlyNeighbours = 'Only for women passengers';
    }
    if (seat?.women_only && p.gender !== undefined && p.gender !== 'female') {
      e.gender = `Seat ${seat.seat_code} is for women only on this trip. Choose another seat.`;
    }
    return e;
  });
  if (errors.some((e) => Object.keys(e).length > 0)) return { ok: false, errors };
  return {
    ok: true,
    passengers: inputs.map((p) => ({
      seat_id: p.seatId,
      name: p.name.trim().replace(/\s+/g, ' '),
      gender: p.gender!,
      women_only_adjacent: p.womenOnlyNeighbours && p.gender === 'female',
    })),
  };
}

/** Time left on a hold: whole seconds and "7:05". */
export function holdTimeLeft(expiresAt: Date, now: Date = new Date()): { seconds: number; label: string; expired: boolean } {
  const seconds = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return { seconds, label, expired: seconds === 0 };
}

export type BookingStage = 'held' | 'hold-expired' | 'confirmed' | 'completed' | 'cancelled' | 'released';

/**
 * Where a booking stands. A hold whose time is up counts as expired at once,
 * even before the database has tidied it up.
 */
export function bookingStage(
  booking: { status: BookingStatus; hold_expires_at: string | null; cancel_reason: string | null },
  now: Date = new Date(),
): BookingStage {
  switch (booking.status) {
    case 'pending_payment':
      return booking.hold_expires_at !== null && new Date(booking.hold_expires_at) > now ? 'held' : 'hold-expired';
    case 'expired':
      return 'hold-expired';
    case 'confirmed':
      return 'confirmed';
    case 'completed':
      return 'completed';
    case 'cancelled':
      // Seats let go before paying are not a cancelled trip.
      return booking.cancel_reason === 'Released before payment' || booking.cancel_reason === 'Replaced by a new hold' ? 'released' : 'cancelled';
  }
}

export const BOOKING_STAGE_LABEL: Record<BookingStage, { label: string; tone: 'neutral' | 'waiting' | 'good' | 'bad' }> = {
  held: { label: 'Seats held', tone: 'waiting' },
  'hold-expired': { label: 'Hold expired', tone: 'neutral' },
  confirmed: { label: 'Confirmed', tone: 'good' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
  released: { label: 'Seats released', tone: 'neutral' },
};
