import { commissionOn } from './commission.ts';
import { BPS_DENOMINATOR, assertBps, assertPaise, divRoundHalfUp } from './money.ts';
import { MAX_BOOKABLE_SEATS } from './settings.ts';

export interface FareRates {
  /** GST included in the listed price, in basis points. */
  gstRateBps: number;
  /** Platform commission on the fare, in basis points. Never above 2000. */
  commissionBps: number;
}

/**
 * How one listed price divides up. The identities always hold exactly:
 *   pricePaise     = farePaise + gstPaise
 *   driverNetPaise = farePaise - commissionPaise
 */
export interface FareBreakdown {
  /** What the passenger pays. GST is inside this number. */
  pricePaise: number;
  /** The price with GST taken out. */
  farePaise: number;
  gstPaise: number;
  /** The platform's share of the fare. */
  commissionPaise: number;
  /** What the driver earns: fare minus commission. */
  driverNetPaise: number;
}

/**
 * Split a listed seat price into fare, GST and commission.
 *
 * The listed price is what the passenger pays. GST is backed out of it
 * (price = fare x (1 + rate)), and commission comes off the driver's share.
 */
export function splitPrice(pricePaise: number, rates: FareRates): FareBreakdown {
  assertPaise(pricePaise, 'price');
  if (pricePaise === 0) {
    throw new RangeError('price must be greater than zero');
  }
  assertBps(rates.gstRateBps, 'GST rate');

  const farePaise = divRoundHalfUp(pricePaise * BPS_DENOMINATOR, BPS_DENOMINATOR + rates.gstRateBps);
  const gstPaise = pricePaise - farePaise;
  const commissionPaise = commissionOn(farePaise, rates.commissionBps);

  return {
    pricePaise,
    farePaise,
    gstPaise,
    commissionPaise,
    driverNetPaise: farePaise - commissionPaise,
  };
}

export function sumBreakdowns(parts: readonly FareBreakdown[]): FareBreakdown {
  const total: FareBreakdown = {
    pricePaise: 0,
    farePaise: 0,
    gstPaise: 0,
    commissionPaise: 0,
    driverNetPaise: 0,
  };
  for (const part of parts) {
    total.pricePaise += part.pricePaise;
    total.farePaise += part.farePaise;
    total.gstPaise += part.gstPaise;
    total.commissionPaise += part.commissionPaise;
    total.driverNetPaise += part.driverNetPaise;
  }
  return total;
}

export interface BookingQuote {
  seats: FareBreakdown[];
  total: FareBreakdown;
}

/**
 * Price a booking of several seats. Each seat is split on its own and the
 * booking is the sum, so cancelling one seat later never leaves a stray paisa.
 */
export function quoteSeats(seatPricesPaise: readonly number[], rates: FareRates): BookingQuote {
  if (seatPricesPaise.length === 0) {
    throw new RangeError('a booking needs at least one seat');
  }
  if (seatPricesPaise.length > MAX_BOOKABLE_SEATS) {
    throw new RangeError(`a vehicle has at most ${MAX_BOOKABLE_SEATS} bookable seats`);
  }
  const seats = seatPricesPaise.map((price) => splitPrice(price, rates));
  return { seats, total: sumBreakdowns(seats) };
}

export type SeatClass = 'front' | 'middle' | 'third_row';

/** Rule 6: the driver's per-seat adjustments to the base price. */
export interface SeatPriceAdjustments {
  /** Added to the base price for the front seat. Zero or more. */
  frontPremiumPaise: number;
  /** Taken off the base price for third-row seats. Zero or more. */
  thirdRowDiscountPaise: number;
}

export const NO_SEAT_ADJUSTMENTS: SeatPriceAdjustments = {
  frontPremiumPaise: 0,
  thirdRowDiscountPaise: 0,
};

/** The listed price of one seat: the base price plus that seat's adjustment. */
export function seatPrice(
  basePricePaise: number,
  seatClass: SeatClass,
  adjustments: SeatPriceAdjustments = NO_SEAT_ADJUSTMENTS,
): number {
  assertPaise(basePricePaise, 'base price');
  assertPaise(adjustments.frontPremiumPaise, 'front seat premium');
  assertPaise(adjustments.thirdRowDiscountPaise, 'third row discount');

  let price = basePricePaise;
  if (seatClass === 'front') {
    price += adjustments.frontPremiumPaise;
  } else if (seatClass === 'third_row') {
    price -= adjustments.thirdRowDiscountPaise;
  }

  if (price <= 0) {
    throw new RangeError('a seat price must be greater than zero after adjustments');
  }
  return price;
}
