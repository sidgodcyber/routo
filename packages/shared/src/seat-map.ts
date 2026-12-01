/**
 * The seat map: a top-down view of the vehicle with the driver's seat, and
 * the rules for choosing seats on it. Vehicles in India drive on the left, so
 * the driver sits front right and seat 1A is front left.
 */

export type SeatState = 'available' | 'taken' | 'yours' | 'blocked';

/** One seat from public.trip_seat_map(). */
export interface MapSeat {
  seat_id: string;
  seat_no: number;
  seat_code: string;
  seat_class: 'front' | 'middle' | 'third_row';
  row_no: number;
  col_no: number;
  price_paise: number;
  state: SeatState;
  /** Beside a woman who asked for women-only neighbours. */
  women_only: boolean;
}

export type SeatCell = { kind: 'seat'; seat: MapSeat } | { kind: 'driver' } | { kind: 'empty' };

const COLUMNS = 3;
const DRIVER_COLUMN = 3;

/** Rows from the front, three cells each, with the driver front right. */
export function seatGrid(seats: readonly MapSeat[]): SeatCell[][] {
  const rows = Math.max(1, ...seats.map((s) => s.row_no));
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: COLUMNS }, (_, c): SeatCell => {
      const seat = seats.find((s) => s.row_no === r + 1 && s.col_no === c + 1);
      if (seat !== undefined) return { kind: 'seat', seat };
      if (r === 0 && c + 1 === DRIVER_COLUMN) return { kind: 'driver' };
      return { kind: 'empty' };
    }),
  );
}

/**
 * A seat beside the driver, in the front row. It has no passenger beside it,
 * so women-only neighbours do not apply to it (D65); the seat map says so.
 */
export function nextToDriver(seat: Pick<MapSeat, 'row_no'>): boolean {
  return seat.row_no === 1;
}

/** A seat that can be chosen: free, or already in the passenger's own hold (a new hold replaces it). */
export function canChoose(seat: MapSeat): boolean {
  return seat.state === 'available' || seat.state === 'yours';
}

/**
 * Taps a seat: chooses it, or lets it go if already chosen. Refuses a seat that
 * cannot be chosen, and more seats than passengers.
 */
export function toggleSeat(
  chosen: readonly string[],
  seat: MapSeat,
  passengers: number,
): { chosen: string[]; problem: string | null } {
  if (chosen.includes(seat.seat_id)) return { chosen: chosen.filter((id) => id !== seat.seat_id), problem: null };
  if (!canChoose(seat)) {
    return { chosen: [...chosen], problem: seat.state === 'blocked' ? `Seat ${seat.seat_code} is not for sale.` : `Seat ${seat.seat_code} is taken.` };
  }
  if (chosen.length >= passengers) {
    return {
      chosen: [...chosen],
      problem: passengers === 1 ? 'You are booking 1 seat. Tap your chosen seat to free it first.' : `You are booking ${passengers} seats. Tap a chosen seat to free it first.`,
    };
  }
  return { chosen: [...chosen, seat.seat_id], problem: null };
}

/** Chosen seats in seat order, dropping any that have since been taken. */
export function stillChoosable(chosen: readonly string[], seats: readonly MapSeat[]): MapSeat[] {
  return seats.filter((s) => chosen.includes(s.seat_id) && canChoose(s)).sort((a, b) => a.seat_no - b.seat_no);
}

export const SEAT_CLASS_LABEL: Record<MapSeat['seat_class'], string> = {
  front: 'Front',
  middle: 'Middle row',
  third_row: 'Third row',
};

/** What a screen reader says for a seat. */
export function seatDescription(seat: MapSeat, chosen: boolean, price: string): string {
  const state =
    chosen ? 'chosen' : seat.state === 'available' ? 'free' : seat.state === 'yours' ? 'held by you' : seat.state === 'taken' ? 'taken' : 'not for sale';
  const women = seat.women_only && canChoose(seat) ? ', women only' : '';
  const driver = nextToDriver(seat) ? ', next to the driver' : '';
  return `Seat ${seat.seat_code}, ${SEAT_CLASS_LABEL[seat.seat_class].toLowerCase()}${driver}, ${price}, ${state}${women}`;
}
