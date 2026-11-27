import { assertPaise, percentOf } from './money.ts';
import type { PlatformSettings } from './settings.ts';

const HOUR_MS = 60 * 60 * 1000;

export type CancellationSettings = Pick<
  PlatformSettings,
  'cancellationWindowHours' | 'cancellationFeeBps' | 'cancellationFeeCapPaise' | 'refundAfterBookingClose'
>;

/**
 * - `free`: earlier than the cancellation window. Full refund.
 * - `fee`: inside the window. The fee is kept, the rest is refunded.
 * - `no_refund`: bookings have closed (or the passenger did not show up).
 * - `driver_cancelled`: the driver cancelled. Always a full refund.
 */
export type CancellationTier = 'free' | 'fee' | 'no_refund' | 'driver_cancelled';

/** Always: feePaise + refundPaise + forfeitedPaise = the seat price paid. */
export interface SeatCancellationQuote {
  tier: CancellationTier;
  /** Cancellation fee kept by the platform. */
  feePaise: number;
  /** Sent back to the passenger. */
  refundPaise: number;
  /**
   * Not refunded because bookings had closed. The seat could not be resold,
   * so this is settled as if the passenger had travelled.
   */
  forfeitedPaise: number;
}

export interface SeatCancellationInput {
  /** What the passenger paid for the seat, GST included. */
  seatPricePaise: number;
  departureAt: Date;
  bookingClosesAt: Date;
  now: Date;
  settings: CancellationSettings;
}

/**
 * Rule 8, for one seat cancelled by the passenger.
 *
 * Free until `cancellationWindowHours` before departure. From then until
 * bookings close: a fee of `cancellationFeeBps` of the seat price, at most
 * `cancellationFeeCapPaise` (10%, capped at Rs 100 by default). Once bookings
 * have closed: no refund, unless `refundAfterBookingClose` is on, in which
 * case the fee rule continues to apply.
 */
export function quoteSeatCancellation(input: SeatCancellationInput): SeatCancellationQuote {
  const { seatPricePaise, departureAt, bookingClosesAt, now, settings } = input;
  assertPaise(seatPricePaise, 'seat price');

  const nowMs = now.getTime();
  const departureMs = departureAt.getTime();
  const closesMs = bookingClosesAt.getTime();
  if (Number.isNaN(nowMs) || Number.isNaN(departureMs) || Number.isNaN(closesMs)) {
    throw new RangeError('cancellation quote needs valid dates');
  }

  if (nowMs >= closesMs && !settings.refundAfterBookingClose) {
    return { tier: 'no_refund', feePaise: 0, refundPaise: 0, forfeitedPaise: seatPricePaise };
  }

  const windowStartsMs = departureMs - settings.cancellationWindowHours * HOUR_MS;
  if (nowMs < windowStartsMs) {
    return { tier: 'free', feePaise: 0, refundPaise: seatPricePaise, forfeitedPaise: 0 };
  }

  const feePaise = Math.min(
    percentOf(seatPricePaise, settings.cancellationFeeBps),
    settings.cancellationFeeCapPaise,
    seatPricePaise,
  );
  return { tier: 'fee', feePaise, refundPaise: seatPricePaise - feePaise, forfeitedPaise: 0 };
}

/** Rule 8: when the driver cancels, the passenger gets everything back. */
export function quoteDriverCancellation(seatPricePaise: number): SeatCancellationQuote {
  assertPaise(seatPricePaise, 'seat price');
  return { tier: 'driver_cancelled', feePaise: 0, refundPaise: seatPricePaise, forfeitedPaise: 0 };
}

/** Totals for cancelling several seats of one booking at once. The fee is per seat. */
export function sumCancellationQuotes(
  quotes: readonly SeatCancellationQuote[],
): Pick<SeatCancellationQuote, 'feePaise' | 'refundPaise' | 'forfeitedPaise'> {
  let feePaise = 0;
  let refundPaise = 0;
  let forfeitedPaise = 0;
  for (const quote of quotes) {
    feePaise += quote.feePaise;
    refundPaise += quote.refundPaise;
    forfeitedPaise += quote.forfeitedPaise;
  }
  return { feePaise, refundPaise, forfeitedPaise };
}
