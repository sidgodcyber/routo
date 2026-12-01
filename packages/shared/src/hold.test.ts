import { describe, expect, it } from 'vitest';
import { bookingStage, holdTimeLeft, parsePassengers, passengerInputs } from './hold.ts';
import type { MapSeat } from './seat-map.ts';

const seats: MapSeat[] = ['2A', '2B'].map((code, i) => ({
  seat_id: `id-${code}`,
  seat_no: i + 2,
  seat_code: code,
  seat_class: 'middle',
  row_no: 2,
  col_no: i + 1,
  price_paise: 65_000,
  state: 'available',
  women_only: code === '2B',
}));

describe('passengerInputs', () => {
  it('starts the first seat with the account holder and leaves the rest empty', () => {
    expect(passengerInputs(seats, { full_name: 'Neha Joshi', gender: 'female' })).toEqual([
      { seatId: 'id-2A', name: 'Neha Joshi', gender: 'female', womenOnlyNeighbours: false },
      { seatId: 'id-2B', name: '', gender: undefined, womenOnlyNeighbours: false },
    ]);
  });
});

describe('parsePassengers', () => {
  it('gives hold_seats() its passengers, names tidied', () => {
    expect(
      parsePassengers(
        [
          { seatId: 'id-2A', name: '  Neha   Joshi ', gender: 'female', womenOnlyNeighbours: true },
          { seatId: 'id-2B', name: 'Asha', gender: 'female', womenOnlyNeighbours: false },
        ],
        seats,
      ),
    ).toEqual({
      ok: true,
      passengers: [
        { seat_id: 'id-2A', name: 'Neha Joshi', gender: 'female', women_only_adjacent: true },
        { seat_id: 'id-2B', name: 'Asha', gender: 'female', women_only_adjacent: false },
      ],
    });
  });

  it('says what is missing, and keeps women-only seats and preferences for women', () => {
    expect(
      parsePassengers(
        [
          { seatId: 'id-2A', name: 'R', gender: undefined, womenOnlyNeighbours: false },
          { seatId: 'id-2B', name: 'Ravi Joshi', gender: 'male', womenOnlyNeighbours: true },
        ],
        seats,
      ),
    ).toEqual({
      ok: false,
      errors: [
        { name: 'Enter the passenger’s name', gender: 'Choose one' },
        { gender: 'Seat 2B is for women only on this trip. Choose another seat.', womenOnlyNeighbours: 'Only for women passengers' },
      ],
    });
  });
});

describe('holdTimeLeft', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  it('counts down in minutes and seconds, and stops at zero', () => {
    expect(holdTimeLeft(new Date('2026-12-02T10:07:05.900Z'), now)).toEqual({ seconds: 425, label: '7:05', expired: false });
    expect(holdTimeLeft(new Date('2026-12-02T09:59:00Z'), now)).toEqual({ seconds: 0, label: '0:00', expired: true });
  });
});

describe('bookingStage', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  const pending = { status: 'pending_payment' as const, cancel_reason: null };
  it('treats a hold whose time is up as expired straight away', () => {
    expect(bookingStage({ ...pending, hold_expires_at: '2026-12-02T10:05:00Z' }, now)).toBe('held');
    expect(bookingStage({ ...pending, hold_expires_at: '2026-12-02T09:59:59Z' }, now)).toBe('hold-expired');
    expect(bookingStage({ status: 'expired', hold_expires_at: null, cancel_reason: null }, now)).toBe('hold-expired');
  });
  it('tells seats let go before paying apart from a cancelled booking', () => {
    expect(bookingStage({ status: 'cancelled', hold_expires_at: null, cancel_reason: 'Released before payment' }, now)).toBe('released');
    expect(bookingStage({ status: 'cancelled', hold_expires_at: null, cancel_reason: 'Driver cancelled' }, now)).toBe('cancelled');
    expect(bookingStage({ status: 'confirmed', hold_expires_at: null, cancel_reason: null }, now)).toBe('confirmed');
  });
});
