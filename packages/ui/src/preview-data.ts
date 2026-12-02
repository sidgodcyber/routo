/**
 * Sample data for the Phase 9 design previews (D95): a connected journey of
 * two legs with a transfer. Nothing here is bookable or comes from the
 * server; the prices are examples, and the total is computed from the legs.
 */
export interface PreviewLeg {
  from: string;
  fromTime: string;
  to: string;
  toTime: string;
  vehicle: string;
  duration: string;
  pricePaise: number;
}

export interface PreviewJourney {
  title: string;
  day: string;
  passengers: number;
  legs: readonly [PreviewLeg, PreviewLeg];
  transfer: { at: string; wait: string };
}

export const PREVIEW_JOURNEY: PreviewJourney = {
  title: 'Nainital to Delhi',
  day: 'Sample day',
  passengers: 1,
  legs: [
    { from: 'Nainital Tallital', fromTime: '06:00', to: 'Haldwani Bus Stand', toTime: '07:15', vehicle: 'Car', duration: '1 h 15 min', pricePaise: 35_000 },
    { from: 'Haldwani Bus Stand', fromTime: '08:00', to: 'Anand Vihar ISBT', toTime: '13:40', vehicle: 'Car', duration: '5 h 40 min', pricePaise: 70_000 },
  ],
  transfer: { at: 'Haldwani Bus Stand', wait: '45 min to change cars' },
};

export function previewTotalPaise(journey: PreviewJourney): number {
  return journey.legs.reduce((sum, leg) => sum + leg.pricePaise, 0);
}
