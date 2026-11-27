/**
 * Money and rate helpers.
 *
 * All money in Routo is an integer number of paise (1 rupee = 100 paise) and
 * all rates are basis points (1% = 100 bps). Nothing here uses floating point
 * for money, so results are exact and identical on every device.
 */

export const BPS_DENOMINATOR = 10_000;

export function assertPaise(value: number, name = 'amount'): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative whole number of paise, got ${value}`);
  }
}

export function assertBps(value: number, name = 'rate'): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > BPS_DENOMINATOR) {
    throw new RangeError(`${name} must be between 0 and ${BPS_DENOMINATOR} basis points, got ${value}`);
  }
}

/** numerator / denominator, rounded to the nearest whole number, halves up. */
export function divRoundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError(`cannot divide ${numerator} by ${denominator}`);
  }
  if (numerator < 0) {
    throw new RangeError(`numerator must not be negative, got ${numerator}`);
  }
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/** `bps` basis points of `amountPaise`, rounded to the nearest paisa. */
export function percentOf(amountPaise: number, bps: number): number {
  assertPaise(amountPaise);
  assertBps(bps);
  return divRoundHalfUp(amountPaise * bps, BPS_DENOMINATOR);
}

export function rupeesToPaise(rupees: number): number {
  const paise = Math.round(rupees * 100);
  assertPaise(paise, 'rupees');
  return paise;
}

/** "₹650" or "₹619.05": whole rupees drop the decimals. */
export function formatINR(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError(`amount must be a whole number of paise, got ${paise}`);
  }
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.trunc(abs / 100);
  const rest = abs % 100;
  const whole = rupees.toLocaleString('en-IN');
  const text = rest === 0 ? whole : `${whole}.${String(rest).padStart(2, '0')}`;
  return `${negative ? '-' : ''}₹${text}`;
}
