import { assertPaise } from './money.ts';

/**
 * Rule 7: a saving is never shown on its own. This type carries the amount
 * together with the price it is compared against, so a screen cannot render
 * "You save Rs 320" without also having "regular fare Rs 970" in hand.
 */
export interface ReturnDealSaving {
  pricePaise: number;
  /** The route's reference seat fare, set by an admin. */
  comparedWithPaise: number;
  savingPaise: number;
  basis: 'route_reference_fare';
}

/**
 * The saving on a return-deal seat, or null when there is nothing honest to
 * show: no reference fare for the route, or a price that is not below it.
 */
export function returnDealSaving(
  pricePaise: number,
  referenceFarePaise: number | null | undefined,
): ReturnDealSaving | null {
  assertPaise(pricePaise, 'price');
  if (referenceFarePaise == null) {
    return null;
  }
  assertPaise(referenceFarePaise, 'reference fare');
  if (pricePaise >= referenceFarePaise) {
    return null;
  }
  return {
    pricePaise,
    comparedWithPaise: referenceFarePaise,
    savingPaise: referenceFarePaise - pricePaise,
    basis: 'route_reference_fare',
  };
}
