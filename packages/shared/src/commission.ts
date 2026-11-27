import { assertPaise, percentOf } from './money.ts';
import { MAX_COMMISSION_BPS } from './settings.ts';

/** Throws unless the rate is a whole number of basis points from 0% to 20%. */
export function assertCommissionBps(commissionBps: number): void {
  if (!Number.isSafeInteger(commissionBps) || commissionBps < 0 || commissionBps > MAX_COMMISSION_BPS) {
    throw new RangeError(
      `commission must be between 0 and ${MAX_COMMISSION_BPS} basis points (20%), got ${commissionBps}`,
    );
  }
}

/**
 * Platform commission on a fare. The fare is the seat price with GST taken
 * out, so commission is never charged on tax.
 */
export function commissionOn(farePaise: number, commissionBps: number): number {
  assertPaise(farePaise, 'fare');
  assertCommissionBps(commissionBps);
  return percentOf(farePaise, commissionBps);
}
