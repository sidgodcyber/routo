import { describe, expect, it } from 'vitest';
import {
  quoteDriverCancellation,
  quoteSeatCancellation,
  sumCancellationQuotes,
  type CancellationSettings,
} from './cancellation.ts';
import { DEFAULT_PLATFORM_SETTINGS } from './settings.ts';

const settings: CancellationSettings = DEFAULT_PLATFORM_SETTINGS;

// Departure Friday 25 April 2025, 06:00 India time. Bookings close 60 minutes before.
const departureAt = new Date('2025-04-25T06:00:00+05:30');
const bookingClosesAt = new Date('2025-04-25T05:00:00+05:30');

function quoteAt(nowIso: string, seatPricePaise = 65_000, overrides: Partial<CancellationSettings> = {}) {
  return quoteSeatCancellation({
    seatPricePaise,
    departureAt,
    bookingClosesAt,
    now: new Date(nowIso),
    settings: { ...settings, ...overrides },
  });
}

describe('passenger cancels a seat', () => {
  it('is free more than 24 hours before departure', () => {
    expect(quoteAt('2025-04-23T10:00:00+05:30')).toEqual({
      tier: 'free',
      feePaise: 0,
      refundPaise: 65_000,
      forfeitedPaise: 0,
    });
  });

  it('is still free one second before the window opens', () => {
    expect(quoteAt('2025-04-24T05:59:59+05:30').tier).toBe('free');
  });

  it('charges the fee from exactly 24 hours before departure', () => {
    expect(quoteAt('2025-04-24T06:00:00+05:30')).toEqual({
      tier: 'fee',
      feePaise: 6_500,
      refundPaise: 58_500,
      forfeitedPaise: 0,
    });
  });

  it('charges 10% of the seat price inside the window', () => {
    expect(quoteAt('2025-04-24T18:00:00+05:30', 65_000).feePaise).toBe(6_500);
    expect(quoteAt('2025-04-24T18:00:00+05:30', 40_000).feePaise).toBe(4_000);
  });

  it('caps the fee at Rs 100', () => {
    expect(quoteAt('2025-04-24T18:00:00+05:30', 100_000).feePaise).toBe(10_000); // exactly at the cap
    expect(quoteAt('2025-04-24T18:00:00+05:30', 150_000)).toEqual({
      tier: 'fee',
      feePaise: 10_000,
      refundPaise: 140_000,
      forfeitedPaise: 0,
    });
  });

  it('still charges only the fee one second before bookings close', () => {
    expect(quoteAt('2025-04-25T04:59:59+05:30').tier).toBe('fee');
  });

  it('refunds nothing once bookings have closed', () => {
    expect(quoteAt('2025-04-25T05:00:00+05:30')).toEqual({
      tier: 'no_refund',
      feePaise: 0,
      refundPaise: 0,
      forfeitedPaise: 65_000,
    });
  });

  it('refunds nothing for a no-show after departure', () => {
    expect(quoteAt('2025-04-25T09:00:00+05:30').tier).toBe('no_refund');
  });

  it('applies the fee after bookings close when that setting is on', () => {
    expect(quoteAt('2025-04-25T05:30:00+05:30', 65_000, { refundAfterBookingClose: true })).toEqual({
      tier: 'fee',
      feePaise: 6_500,
      refundPaise: 58_500,
      forfeitedPaise: 0,
    });
  });

  it('follows a different window, fee and cap when the settings change', () => {
    const custom = { cancellationWindowHours: 12, cancellationFeeBps: 500, cancellationFeeCapPaise: 2_000 };
    expect(quoteAt('2025-04-24T12:00:00+05:30', 65_000, custom).tier).toBe('free'); // 18 hours before
    expect(quoteAt('2025-04-24T20:00:00+05:30', 30_000, custom).feePaise).toBe(1_500); // 5%
    expect(quoteAt('2025-04-24T20:00:00+05:30', 65_000, custom).feePaise).toBe(2_000); // capped
  });

  it('never charges a fee above the seat price', () => {
    const quote = quoteAt('2025-04-24T18:00:00+05:30', 50, { cancellationFeeBps: 10_000 });
    expect(quote.feePaise).toBe(50);
    expect(quote.refundPaise).toBe(0);
  });

  it('always accounts for the whole seat price', () => {
    const moments = [
      '2025-04-20T06:00:00+05:30',
      '2025-04-24T06:00:00+05:30',
      '2025-04-24T23:00:00+05:30',
      '2025-04-25T05:00:00+05:30',
      '2025-04-26T06:00:00+05:30',
    ];
    for (const moment of moments) {
      for (const price of [1, 999, 65_000, 100_000, 250_000]) {
        const quote = quoteAt(moment, price);
        expect(quote.feePaise + quote.refundPaise + quote.forfeitedPaise).toBe(price);
      }
    }
  });

  it('rejects invalid input', () => {
    expect(() => quoteAt('not a date')).toThrow(RangeError);
    expect(() => quoteAt('2025-04-24T18:00:00+05:30', -1)).toThrow(RangeError);
  });
});

describe('fee is per seat', () => {
  it('charges Rs 195 for three Rs 650 seats, not a single capped Rs 100', () => {
    const quotes = [65_000, 65_000, 65_000].map((price) => quoteAt('2025-04-24T18:00:00+05:30', price));
    expect(sumCancellationQuotes(quotes)).toEqual({ feePaise: 19_500, refundPaise: 175_500, forfeitedPaise: 0 });
  });

  it('charges the same for one seat whether or not the others are cancelled too', () => {
    const alone = quoteAt('2025-04-24T18:00:00+05:30', 65_000);
    const together = sumCancellationQuotes([alone, quoteAt('2025-04-24T18:00:00+05:30', 70_000)]);
    expect(together.feePaise).toBe(alone.feePaise + 7_000);
  });
});

describe('driver cancels', () => {
  it('refunds the passenger in full, whatever the timing', () => {
    expect(quoteDriverCancellation(65_000)).toEqual({
      tier: 'driver_cancelled',
      feePaise: 0,
      refundPaise: 65_000,
      forfeitedPaise: 0,
    });
  });
});
