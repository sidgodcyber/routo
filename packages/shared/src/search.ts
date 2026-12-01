/**
 * Ride search in Routo: the places a passenger can choose, the search form,
 * and the filters on the results. The database does the searching
 * (public.search_trips); this decides what is asked and how results are shown.
 */
import { addDays, indiaDate, indiaTime } from './india-time.ts';
import { type ReturnDealSaving, returnDealSaving } from './return-deal.ts';

export const MAX_PASSENGERS = 6;
/** How far ahead the day chips reach. */
export const SEARCH_DAYS_AHEAD = 30;

export interface HubOption {
  hubId: string;
  hubName: string;
  cityId: string;
  cityName: string;
}

/** A place to search from or to: one hub, or every hub in a city. */
export interface Place {
  key: string;
  label: string;
  /** Shown under the label, such as the city of a hub. */
  detail: string;
  hubIds: string[];
}

/**
 * The places to offer, by city. A city with more than one hub also gets
 * "Anywhere in <city>", listed first, since many people only know the city.
 */
export function placeOptions(hubs: readonly HubOption[]): Place[] {
  const byCity = new Map<string, HubOption[]>();
  for (const hub of hubs) {
    const list = byCity.get(hub.cityId) ?? [];
    if (!list.some((h) => h.hubId === hub.hubId)) list.push(hub);
    byCity.set(hub.cityId, list);
  }
  const cities = [...byCity.values()].sort((a, b) => a[0]!.cityName.localeCompare(b[0]!.cityName));
  return cities.flatMap((list) => {
    const city = list[0]!;
    const sorted = [...list].sort((a, b) => a.hubName.localeCompare(b.hubName));
    const hubs: Place[] = sorted.map((h) => ({ key: `hub:${h.hubId}`, label: h.hubName, detail: h.cityName, hubIds: [h.hubId] }));
    if (sorted.length < 2) return hubs;
    return [
      { key: `city:${city.cityId}`, label: `Anywhere in ${city.cityName}`, detail: `${sorted.length} pickup points`, hubIds: sorted.map((h) => h.hubId) },
      ...hubs,
    ];
  });
}

export interface SearchForm {
  from: Place | undefined;
  to: Place | undefined;
  /** YYYY-MM-DD, a day in India. */
  date: string | undefined;
  passengers: number;
}

export interface SearchQuery {
  fromHubIds: string[];
  toHubIds: string[];
  date: string;
  passengers: number;
}

export type SearchErrors = Partial<Record<'from' | 'to' | 'date' | 'passengers', string>>;

export function parseSearch(form: SearchForm, now: Date = new Date()): { ok: true; query: SearchQuery } | { ok: false; errors: SearchErrors } {
  const errors: SearchErrors = {};
  if (form.from === undefined) errors.from = 'Choose where you are leaving from';
  if (form.to === undefined) errors.to = 'Choose where you are going';
  if (form.from !== undefined && form.to !== undefined && form.from.hubIds.some((id) => form.to!.hubIds.includes(id))) {
    errors.to = 'Choose a different place to go to';
  }
  const today = indiaDate(now);
  if (form.date === undefined) errors.date = 'Choose a day';
  else if (form.date < today || form.date > addDays(today, SEARCH_DAYS_AHEAD)) errors.date = 'Choose a day in the next month';
  if (!Number.isInteger(form.passengers) || form.passengers < 1 || form.passengers > MAX_PASSENGERS) {
    errors.passengers = `Between 1 and ${MAX_PASSENGERS} passengers`;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    query: { fromHubIds: form.from!.hubIds, toHubIds: form.to!.hubIds, date: form.date!, passengers: form.passengers },
  };
}

/** One result from public.search_trips(). Times are ISO strings, as the API returns them. */
export interface RideResult {
  trip_id: string;
  pickup_stop_id: string;
  pickup_hub_name: string;
  pickup_at: string;
  drop_stop_id: string;
  drop_hub_name: string;
  drop_at: string;
  booking_closes_at: string;
  seats_left: number;
  min_price_paise: number;
  max_price_paise: number;
  is_return_deal: boolean;
  compare_at_fare_paise: number | null;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_color: string | null;
  has_ac: boolean;
  layout_code: string;
  driver_name: string;
  driver_rating: number | null;
  driver_rating_count: number;
  /** The signed-in driver's own trip: shown so they see their listing, but not bookable (D69). */
  is_own_trip: boolean;
}

export type TimeOfDay = 'early' | 'morning' | 'afternoon' | 'evening';

export const TIME_OF_DAY: readonly { value: TimeOfDay; label: string }[] = [
  { value: 'early', label: 'Before 6 am' },
  { value: 'morning', label: '6 am to noon' },
  { value: 'afternoon', label: 'Noon to 5 pm' },
  { value: 'evening', label: 'After 5 pm' },
];

/** When in the Indian day a pickup falls. */
export function timeOfDay(instant: Date): TimeOfDay {
  const hour = Number(indiaTime(instant).slice(0, 2));
  if (hour < 6) return 'early';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

export type RideSort = 'earliest' | 'cheapest';

export interface RideFilters {
  /** Empty means any time. */
  times: TimeOfDay[];
  acOnly: boolean;
  dealsOnly: boolean;
  sort: RideSort;
}

export const NO_RIDE_FILTERS: RideFilters = { times: [], acOnly: false, dealsOnly: false, sort: 'earliest' };

export function applyRideFilters(rides: readonly RideResult[], filters: RideFilters): RideResult[] {
  const kept = rides.filter(
    (r) =>
      (filters.times.length === 0 || filters.times.includes(timeOfDay(new Date(r.pickup_at)))) &&
      (!filters.acOnly || r.has_ac) &&
      (!filters.dealsOnly || r.is_return_deal),
  );
  const byTime = (a: RideResult, b: RideResult) => a.pickup_at.localeCompare(b.pickup_at);
  return kept.sort(
    filters.sort === 'cheapest' ? (a, b) => a.min_price_paise - b.min_price_paise || byTime(a, b) : byTime,
  );
}

/** "5 h 40 min", "45 min". */
export function durationLabel(from: Date, to: Date): string {
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/**
 * A return deal's saving with what it is compared with (rule 7), or null when
 * the ride is not a deal or there is nothing honest to compare it with.
 */
export function rideDeal(ride: Pick<RideResult, 'is_return_deal' | 'min_price_paise' | 'compare_at_fare_paise'>): ReturnDealSaving | null {
  if (!ride.is_return_deal) return null;
  return returnDealSaving(ride.min_price_paise, ride.compare_at_fare_paise);
}

/** "1 seat left", "4 seats left". */
export function seatsLeftLabel(count: number): string {
  return count === 1 ? '1 seat left' : `${count} seats left`;
}
