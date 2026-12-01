import { describe, expect, it } from 'vitest';
import {
  type HubOption,
  NO_RIDE_FILTERS,
  type RideResult,
  applyRideFilters,
  durationLabel,
  parseSearch,
  placeOptions,
  rideDeal,
  seatsLeftLabel,
  timeOfDay,
} from './search.ts';

const hubs: HubOption[] = [
  { hubId: 'kg', hubName: 'Kashmere Gate ISBT', cityId: 'del', cityName: 'Delhi' },
  { hubId: 'hbs', hubName: 'Haldwani Bus Stand', cityId: 'hld', cityName: 'Haldwani' },
  { hubId: 'av', hubName: 'Anand Vihar ISBT', cityId: 'del', cityName: 'Delhi' },
  { hubId: 'av', hubName: 'Anand Vihar ISBT', cityId: 'del', cityName: 'Delhi' },
];

describe('placeOptions', () => {
  it('lists hubs by city, with "Anywhere in" first for a city with several hubs', () => {
    expect(placeOptions(hubs).map((p) => [p.label, p.hubIds])).toEqual([
      ['Anywhere in Delhi', ['av', 'kg']],
      ['Anand Vihar ISBT', ['av']],
      ['Kashmere Gate ISBT', ['kg']],
      ['Haldwani Bus Stand', ['hbs']],
    ]);
  });
});

describe('parseSearch', () => {
  const now = new Date('2026-12-02T06:00:00Z');
  const [delhi, anandVihar, , haldwani] = placeOptions(hubs);

  it('turns a complete form into a query', () => {
    expect(parseSearch({ from: haldwani, to: delhi, date: '2026-12-03', passengers: 2 }, now)).toEqual({
      ok: true,
      query: { fromHubIds: ['hbs'], toHubIds: ['av', 'kg'], date: '2026-12-03', passengers: 2 },
    });
  });

  it('says what is missing or wrong', () => {
    expect(parseSearch({ from: undefined, to: undefined, date: undefined, passengers: 0 }, now)).toEqual({
      ok: false,
      errors: {
        from: 'Choose where you are leaving from',
        to: 'Choose where you are going',
        date: 'Choose a day',
        passengers: 'Between 1 and 6 passengers',
      },
    });
    expect(parseSearch({ from: delhi, to: anandVihar, date: '2026-12-01', passengers: 7 }, now)).toEqual({
      ok: false,
      errors: { to: 'Choose a different place to go to', date: 'Choose a day in the next month', passengers: 'Between 1 and 6 passengers' },
    });
  });

  it('counts days in India: just after midnight there is already the next day', () => {
    const lateUtc = new Date('2026-12-02T19:00:00Z'); // 00:30 on 3 Dec in India
    expect(parseSearch({ from: haldwani, to: delhi, date: '2026-12-02', passengers: 1 }, lateUtc).ok).toBe(false);
    expect(parseSearch({ from: haldwani, to: delhi, date: '2026-12-03', passengers: 1 }, lateUtc).ok).toBe(true);
  });
});

function ride(overrides: Partial<RideResult>): RideResult {
  return {
    trip_id: 't',
    pickup_stop_id: 'p',
    pickup_hub_name: 'Haldwani Bus Stand',
    pickup_at: '2026-12-03T00:00:00Z', // 05:30 in India
    drop_stop_id: 'd',
    drop_hub_name: 'Anand Vihar ISBT',
    drop_at: '2026-12-03T05:40:00Z',
    booking_closes_at: '2026-12-02T23:00:00Z',
    seats_left: 4,
    min_price_paise: 65_000,
    max_price_paise: 70_000,
    is_return_deal: false,
    compare_at_fare_paise: null,
    vehicle_make: 'Toyota',
    vehicle_model: 'Innova Crysta',
    vehicle_color: 'White',
    has_ac: true,
    layout_code: 'suv_6_bench',
    driver_name: 'Mohan',
    driver_rating: null,
    driver_rating_count: 0,
    is_own_trip: false,
    ...overrides,
  };
}

describe('ride filters', () => {
  const early = ride({ trip_id: 'early', min_price_paise: 70_000 });
  const noon = ride({ trip_id: 'noon', pickup_at: '2026-12-03T07:00:00Z', has_ac: false, min_price_paise: 55_000 });
  const deal = ride({ trip_id: 'deal', pickup_at: '2026-12-03T12:00:00Z', is_return_deal: true, compare_at_fare_paise: 65_000, min_price_paise: 55_000 });
  const all = [deal, noon, early];
  const ids = (rides: RideResult[]) => rides.map((r) => r.trip_id);

  it('puts the time of day in India', () => {
    expect([early, noon, deal].map((r) => timeOfDay(new Date(r.pickup_at)))).toEqual(['early', 'afternoon', 'evening']);
  });

  it('sorts by pickup time, or by price with time breaking ties', () => {
    expect(ids(applyRideFilters(all, NO_RIDE_FILTERS))).toEqual(['early', 'noon', 'deal']);
    expect(ids(applyRideFilters(all, { ...NO_RIDE_FILTERS, sort: 'cheapest' }))).toEqual(['noon', 'deal', 'early']);
  });

  it('keeps the chosen times, air conditioning and deals', () => {
    expect(ids(applyRideFilters(all, { ...NO_RIDE_FILTERS, times: ['early', 'evening'] }))).toEqual(['early', 'deal']);
    expect(ids(applyRideFilters(all, { ...NO_RIDE_FILTERS, acOnly: true }))).toEqual(['early', 'deal']);
    expect(ids(applyRideFilters(all, { ...NO_RIDE_FILTERS, dealsOnly: true }))).toEqual(['deal']);
  });

  it('shows a deal only with the fare it is compared with (rule 7)', () => {
    expect(rideDeal(deal)).toEqual({ pricePaise: 55_000, comparedWithPaise: 65_000, savingPaise: 10_000, basis: 'route_reference_fare' });
    expect(rideDeal(early)).toBeNull();
    expect(rideDeal({ ...deal, compare_at_fare_paise: null })).toBeNull();
  });
});

describe('labels', () => {
  it('says how long a ride takes and how many seats are left', () => {
    const at = new Date('2026-12-03T00:00:00Z');
    expect(durationLabel(at, new Date(at.getTime() + 340 * 60_000))).toBe('5 h 40 min');
    expect(durationLabel(at, new Date(at.getTime() + 45 * 60_000))).toBe('45 min');
    expect(durationLabel(at, new Date(at.getTime() + 120 * 60_000))).toBe('2 h');
    expect([seatsLeftLabel(1), seatsLeftLabel(3)]).toEqual(['1 seat left', '3 seats left']);
  });
});
