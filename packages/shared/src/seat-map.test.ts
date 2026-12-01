import { describe, expect, it } from 'vitest';
import { type MapSeat, nextToDriver, seatDescription, seatGrid, stillChoosable, toggleSeat } from './seat-map.ts';

function seat(code: string, row: number, col: number, overrides: Partial<MapSeat> = {}): MapSeat {
  return {
    seat_id: code,
    seat_no: row * 10 + col,
    seat_code: code,
    seat_class: row === 1 ? 'front' : row === 2 ? 'middle' : 'third_row',
    row_no: row,
    col_no: col,
    price_paise: 65_000,
    state: 'available',
    women_only: false,
    ...overrides,
  };
}

const bench = [seat('1A', 1, 1), seat('2A', 2, 1), seat('2B', 2, 2), seat('2C', 2, 3), seat('3A', 3, 1), seat('3C', 3, 3)];

describe('seatGrid', () => {
  it('draws the vehicle from the front, with the driver front right', () => {
    const shape = seatGrid(bench).map((row) => row.map((c) => (c.kind === 'seat' ? c.seat.seat_code : c.kind)));
    expect(shape).toEqual([
      ['1A', 'empty', 'driver'],
      ['2A', '2B', '2C'],
      ['3A', 'empty', '3C'],
    ]);
  });
});

describe('toggleSeat', () => {
  it('chooses and frees seats, up to the number of passengers', () => {
    let state = toggleSeat([], bench[1]!, 2);
    state = toggleSeat(state.chosen, bench[2]!, 2);
    expect(state).toEqual({ chosen: ['2A', '2B'], problem: null });
    expect(toggleSeat(state.chosen, bench[3]!, 2)).toEqual({
      chosen: ['2A', '2B'],
      problem: 'You are booking 2 seats. Tap a chosen seat to free it first.',
    });
    expect(toggleSeat(state.chosen, bench[1]!, 2)).toEqual({ chosen: ['2B'], problem: null });
  });

  it('refuses taken and blocked seats but allows the passenger\'s own held seat', () => {
    expect(toggleSeat([], seat('2A', 2, 1, { state: 'taken' }), 1).problem).toBe('Seat 2A is taken.');
    expect(toggleSeat([], seat('2A', 2, 1, { state: 'blocked' }), 1).problem).toBe('Seat 2A is not for sale.');
    expect(toggleSeat([], seat('2A', 2, 1, { state: 'yours' }), 1)).toEqual({ chosen: ['2A'], problem: null });
  });
});

describe('stillChoosable', () => {
  it('drops chosen seats someone else has since taken, and keeps seat order', () => {
    const fresh = bench.map((s) => (s.seat_code === '2B' ? { ...s, state: 'taken' as const } : s));
    expect(stillChoosable(['3A', '2B', '1A'], fresh).map((s) => s.seat_code)).toEqual(['1A', '3A']);
  });
});

describe('seatDescription', () => {
  it('reads out the seat for screen readers', () => {
    expect(seatDescription(seat('2B', 2, 2, { women_only: true }), false, '₹650')).toBe('Seat 2B, middle row, ₹650, free, women only');
    expect(seatDescription(seat('1A', 1, 1, { state: 'taken' }), false, '₹700')).toBe('Seat 1A, front, next to the driver, ₹700, taken');
  });

  it('marks only the front row as next to the driver (D65)', () => {
    expect(bench.filter(nextToDriver).map((s) => s.seat_code)).toEqual(['1A']);
  });
});
