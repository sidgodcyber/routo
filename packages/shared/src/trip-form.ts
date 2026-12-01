/**
 * Routo Partner's "create trip" form: what the driver types, checked and
 * turned into the arguments of the database function public.create_trip().
 * The database checks everything again; this exists so the driver sees what
 * is wrong next to the field, and what each seat will earn, before sending.
 */
import {
  type FareBreakdown,
  type FareRates,
  type SeatClass,
  type SeatPriceAdjustments,
  seatPrice,
  splitPrice,
} from './fare.ts';
import { indiaDateTime, parseClockTime } from './india-time.ts';

export interface LayoutSeat {
  seat_code: string;
  seat_class: SeatClass;
}

/** The highest seat price the form accepts, as a guard against typing an extra zero. */
export const MAX_SEAT_PRICE_RUPEES = 10_000;

export interface TripFormInput {
  routeId: string | undefined;
  vehicleId: string | undefined;
  /** YYYY-MM-DD, in India. */
  date: string | undefined;
  /** As typed, 24-hour, e.g. "06:30". */
  time: string;
  /** Whole rupees, as typed. */
  basePrice: string;
  /** Extra for the front seat, whole rupees (rule 6: front seat premium). Blank means none. */
  frontExtra: string;
  /** Less for third-row seats, whole rupees (rule 6: third row discount). Blank means none. */
  thirdRowDiscount: string;
  pickupHubIds: readonly string[];
  dropHubIds: readonly string[];
  returnDeal: boolean;
}

export type TripFormField = Exclude<keyof TripFormInput, 'returnDeal'>;
export type TripFormErrors = Partial<Record<TripFormField, string>>;

export interface TripFormContext {
  now: Date;
  /** platform_settings.booking_cutoff_minutes */
  bookingCutoffMinutes: number;
  /** The chosen vehicle's seats, or null before a vehicle is chosen. */
  seats: readonly LayoutSeat[] | null;
}

/** The arguments of public.create_trip(), less p_publish, which the button decides. */
export interface CreateTripArgs {
  p_vehicle_id: string;
  p_route_id: string;
  p_departure_at: string;
  p_base_seat_price_paise: number;
  p_pickup_hub_ids: string[];
  p_drop_hub_ids: string[];
  /** Seat code to paise added to the base price (negative for a discount). */
  p_seat_adjustments: Record<string, number>;
  p_is_return_deal: boolean;
}

export interface SeatPrice {
  seatCode: string;
  seatClass: SeatClass;
  pricePaise: number;
}

/** Whole rupees as typed ("650", "₹ 650", "1,200") to paise; null if blank, NaN if not a whole number. */
function rupeesField(input: string): number | null {
  const cleaned = input.replace(/[₹,\s]/g, '');
  if (cleaned === '') return null;
  return /^\d{1,6}$/.test(cleaned) ? Number(cleaned) * 100 : Number.NaN;
}

/** Each seat's price (rule 6, via seatPrice()): middle seats stay at the base. */
export function seatPrices(
  seats: readonly LayoutSeat[],
  basePaise: number,
  adjustments: SeatPriceAdjustments,
): SeatPrice[] {
  return seats.map((s) => ({
    seatCode: s.seat_code,
    seatClass: s.seat_class,
    pricePaise: seatPrice(basePaise, s.seat_class, adjustments),
  }));
}

export type TripFormResult =
  | { ok: true; args: CreateTripArgs; seats: SeatPrice[] }
  | { ok: false; errors: TripFormErrors };

export function parseTripForm(input: TripFormInput, context: TripFormContext): TripFormResult {
  const errors: TripFormErrors = {};

  if (input.routeId === undefined) errors.routeId = 'Choose a route';
  if (input.vehicleId === undefined) errors.vehicleId = 'Choose a vehicle';
  if (input.date === undefined) errors.date = 'Choose a day';

  const time = parseClockTime(input.time);
  if (time === null) errors.time = 'Enter the time as HH:MM, for example 06:30';

  let departure: Date | null = null;
  if (input.date !== undefined && time !== null) {
    departure = indiaDateTime(input.date, time);
    const closes = departure.getTime() - context.bookingCutoffMinutes * 60_000;
    if (departure.getTime() <= context.now.getTime()) {
      errors.time = 'That time has already passed';
    } else if (closes <= context.now.getTime()) {
      errors.time = `Bookings close ${context.bookingCutoffMinutes} minutes before departure, so choose a later time`;
    }
  }

  const base = rupeesField(input.basePrice);
  if (base === null) errors.basePrice = 'Enter the seat price';
  else if (Number.isNaN(base) || base <= 0) errors.basePrice = 'Enter whole rupees, for example 650';
  else if (base > MAX_SEAT_PRICE_RUPEES * 100) errors.basePrice = `Keep it under ₹${MAX_SEAT_PRICE_RUPEES.toLocaleString('en-IN')}`;

  const frontExtra = rupeesField(input.frontExtra) ?? 0;
  if (Number.isNaN(frontExtra)) errors.frontExtra = 'Enter whole rupees, or leave it blank';

  const thirdRowDiscount = rupeesField(input.thirdRowDiscount) ?? 0;
  if (Number.isNaN(thirdRowDiscount)) errors.thirdRowDiscount = 'Enter whole rupees, or leave it blank';
  else if (base !== null && base > 0 && thirdRowDiscount >= base) {
    errors.thirdRowDiscount = 'The discount must be less than the seat price';
  }

  if (input.pickupHubIds.length === 0) errors.pickupHubIds = 'Choose at least one pickup';
  if (input.dropHubIds.length === 0) errors.dropHubIds = 'Choose at least one drop';

  if (
    Object.keys(errors).length > 0 ||
    input.routeId === undefined ||
    input.vehicleId === undefined ||
    departure === null ||
    base === null ||
    context.seats === null
  ) {
    return { ok: false, errors };
  }

  const seats = seatPrices(context.seats, base, {
    frontPremiumPaise: frontExtra,
    thirdRowDiscountPaise: thirdRowDiscount,
  });
  const adjustments: Record<string, number> = {};
  for (const s of seats) {
    if (s.pricePaise !== base) adjustments[s.seatCode] = s.pricePaise - base;
  }

  return {
    ok: true,
    seats,
    args: {
      p_vehicle_id: input.vehicleId,
      p_route_id: input.routeId,
      p_departure_at: departure.toISOString(),
      p_base_seat_price_paise: base,
      p_pickup_hub_ids: [...input.pickupHubIds],
      p_drop_hub_ids: [...input.dropHubIds],
      p_seat_adjustments: adjustments,
      p_is_return_deal: input.returnDeal,
    },
  };
}

export interface TripEarnings {
  perSeat: (SeatPrice & { breakdown: FareBreakdown })[];
  /** If every seat sells. */
  full: { pricePaise: number; driverNetPaise: number };
}

/** What the driver earns per seat and for a full car, after GST and commission (D2, D3). */
export function tripEarnings(seats: readonly SeatPrice[], rates: FareRates): TripEarnings {
  const perSeat = seats.map((s) => ({ ...s, breakdown: splitPrice(s.pricePaise, rates) }));
  return {
    perSeat,
    full: {
      pricePaise: perSeat.reduce((sum, s) => sum + s.breakdown.pricePaise, 0),
      driverNetPaise: perSeat.reduce((sum, s) => sum + s.breakdown.driverNetPaise, 0),
    },
  };
}

export interface RouteStop {
  hubId: string;
  name: string;
  kind: 'pickup' | 'drop';
  seq: number;
  /** Typical minutes after the route's first pickup (route_hubs.offset_minutes). */
  offsetMinutes: number;
}

/**
 * When the trip reaches each chosen hub, as create_trip() will store it: the
 * route's typical offsets, counted from the first pickup the driver chose.
 */
export function stopSchedule(
  hubs: readonly RouteStop[],
  chosen: ReadonlySet<string>,
  departure: Date,
): (RouteStop & { at: Date })[] {
  const picked = hubs.filter((h) => chosen.has(h.hubId));
  const firstPickup = Math.min(...picked.filter((h) => h.kind === 'pickup').map((h) => h.offsetMinutes));
  if (!Number.isFinite(firstPickup)) return [];
  return picked
    .map((h) => ({ ...h, at: new Date(departure.getTime() + (h.offsetMinutes - firstPickup) * 60_000) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
