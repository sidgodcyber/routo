/**
 * What Routo reads and writes for search, the seat map and seat holds. Plain
 * functions over a supabase-js client, with no React Native, so the
 * end-to-end tests run this exact code against the local stack
 * (e2e/passenger-flow.test.ts). Seats are only ever taken by the database's
 * hold_seats(), as the signed-in passenger.
 */
import type { BookingStatus, Gender, HoldPassenger, HubOption, MapSeat, RideResult, SearchQuery } from '@routo/shared';
import type { RoutoClient } from './auth.ts';

/** The hubs passengers can leave from and go to, on routes that are open. */
export async function fetchPlaces(client: RoutoClient): Promise<{ from: HubOption[]; to: HubOption[] }> {
  const { data, error } = await client
    .from('route_hubs')
    .select('kind, hubs!inner(id, name, is_active, cities!inner(id, name)), routes!inner(is_active)')
    .eq('routes.is_active', true)
    .eq('hubs.is_active', true);
  if (error) throw error;
  type Row = { kind: 'pickup' | 'drop'; hubs: { id: string; name: string; cities: { id: string; name: string } } };
  const option = (r: Row): HubOption => ({ hubId: r.hubs.id, hubName: r.hubs.name, cityId: r.hubs.cities.id, cityName: r.hubs.cities.name });
  const rows = data as unknown as Row[];
  return { from: rows.filter((r) => r.kind === 'pickup').map(option), to: rows.filter((r) => r.kind === 'drop').map(option) };
}

export async function searchTrips(client: RoutoClient, query: SearchQuery): Promise<RideResult[]> {
  const { data, error } = await client.rpc('search_trips', {
    p_from_hub_ids: query.fromHubIds,
    p_to_hub_ids: query.toHubIds,
    p_date: query.date,
    p_passengers: query.passengers,
  });
  if (error) throw error;
  return data as RideResult[];
}

export interface TripListing {
  trip_id: string;
  status: string;
  departure_at: string;
  booking_closes_at: string;
  is_return_deal: boolean;
  compare_at_fare_paise: number | null;
  notes: string | null;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_color: string | null;
  has_ac: boolean;
  layout_code: string;
  /** Only once the passenger has paid for a seat on this trip (D33). */
  registration_number: string | null;
  driver_name: string;
  driver_rating: number | null;
  driver_rating_count: number;
  origin_city: string;
  dest_city: string;
  /** The signed-in driver's own trip (D69). */
  is_own_trip: boolean;
}

export interface TripStop {
  id: string;
  kind: 'pickup' | 'drop';
  scheduled_at: string;
  hubName: string;
  landmark: string | null;
}

export interface TripView {
  listing: TripListing;
  stops: TripStop[];
  seats: MapSeat[];
}

export async function fetchSeatMap(client: RoutoClient, tripId: string): Promise<MapSeat[]> {
  const { data, error } = await client.rpc('trip_seat_map', { p_trip_id: tripId });
  if (error) throw error;
  return data as MapSeat[];
}

/** A published trip as a passenger sees it, or null if it is not (or no longer) visible. */
export async function fetchTripView(client: RoutoClient, tripId: string): Promise<TripView | null> {
  const [listing, stops, seats] = await Promise.all([
    client.rpc('trip_listing', { p_trip_id: tripId }),
    client.from('trip_stops').select('id, kind, scheduled_at, route_hubs(hubs(name, landmark))').eq('trip_id', tripId).order('scheduled_at'),
    fetchSeatMap(client, tripId),
  ]);
  if (listing.error) throw listing.error;
  if (stops.error) throw stops.error;
  const row = (listing.data as TripListing[])[0];
  if (row === undefined) return null;
  // A stop reaches its hub through the route's list of hubs (D13).
  type StopRow = { id: string; kind: 'pickup' | 'drop'; scheduled_at: string; route_hubs: { hubs: { name: string; landmark: string | null } } };
  return {
    listing: row,
    stops: (stops.data as unknown as StopRow[]).map((s) => ({
      id: s.id,
      kind: s.kind,
      scheduled_at: s.scheduled_at,
      hubName: s.route_hubs.hubs.name,
      landmark: s.route_hubs.hubs.landmark,
    })),
    seats,
  };
}

export interface HoldArgs {
  tripId: string;
  pickupStopId: string;
  dropStopId: string;
  passengers: HoldPassenger[];
}

/** Holds the seats, all or none. Resolves to the new booking, which waits for payment. */
export async function holdSeats(client: RoutoClient, args: HoldArgs): Promise<string> {
  const { data, error } = await client.rpc('hold_seats', {
    p_trip_id: args.tripId,
    p_pickup_stop_id: args.pickupStopId,
    p_drop_stop_id: args.dropStopId,
    p_passengers: args.passengers as unknown as never,
  });
  if (error) throw error;
  return data;
}

export async function releaseHold(client: RoutoClient, bookingId: string): Promise<void> {
  const { error } = await client.rpc('release_hold', { p_booking_id: bookingId });
  if (error) throw error;
}

export interface BookingSeat {
  seatCode: string;
  passengerName: string;
  passengerGender: Gender;
  womenOnlyNeighbours: boolean;
  pricePaise: number;
}

export interface BookingSummary {
  id: string;
  code: string;
  status: BookingStatus;
  totalPaise: number;
  gstPaise: number;
  holdExpiresAt: string | null;
  cancelReason: string | null;
  /** Who cancelled: the passenger, the driver, Routo staff, or the system. */
  cancelledBy: string | null;
  createdAt: string;
  /** Refunded or to be refunded, and the cancellation fee kept (rule 8). */
  refundPaise: number;
  cancellationFeePaise: number;
  /** The refunds sent for this booking, and where each stands. */
  refunds: { amountPaise: number; status: 'pending' | 'processed' | 'failed' }[];
  tripId: string;
  origin: string;
  destination: string;
  pickup: { hubName: string; at: string; lat: number; lng: number };
  drop: { hubName: string; at: string; lat: number; lng: number };
  seats: BookingSeat[];
}

const BOOKING_SELECT =
  'id, code, status, total_paise, gst_paise, hold_expires_at, cancel_reason, cancelled_by, created_at, ' +
  'refund_paise, cancellation_fee_paise, refunds(amount_paise, status), ' +
  'booking_legs(trip_id, ' +
  'trips(origin:routes(origin_city:cities!routes_origin_city_id_fkey(name), dest_city:cities!routes_dest_city_id_fkey(name))), ' +
  'pickup:trip_stops!booking_legs_pickup_fkey(scheduled_at, route_hubs(hubs(name, lat, lng))), ' +
  'drop:trip_stops!booking_legs_drop_fkey(scheduled_at, route_hubs(hubs(name, lat, lng))), ' +
  'booking_seats(passenger_name, passenger_gender, women_only_adjacent, price_paise, trip_seats(seat_code)))';

type BookingRow = {
  id: string;
  code: string;
  status: BookingStatus;
  total_paise: number;
  gst_paise: number;
  hold_expires_at: string | null;
  cancel_reason: string | null;
  cancelled_by: string | null;
  created_at: string;
  refund_paise: number;
  cancellation_fee_paise: number;
  refunds: { amount_paise: number; status: 'pending' | 'processed' | 'failed' }[];
  booking_legs: {
    trip_id: string;
    trips: { origin: { origin_city: { name: string }; dest_city: { name: string } } };
    pickup: { scheduled_at: string; route_hubs: { hubs: { name: string; lat: number; lng: number } } };
    drop: { scheduled_at: string; route_hubs: { hubs: { name: string; lat: number; lng: number } } };
    booking_seats: {
      passenger_name: string;
      passenger_gender: Gender;
      women_only_adjacent: boolean;
      price_paise: number;
      trip_seats: { seat_code: string };
    }[];
  }[];
};

function bookingFrom(row: BookingRow): BookingSummary {
  const leg = row.booking_legs[0]!;
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    totalPaise: row.total_paise,
    gstPaise: row.gst_paise,
    holdExpiresAt: row.hold_expires_at,
    cancelReason: row.cancel_reason,
    cancelledBy: row.cancelled_by,
    createdAt: row.created_at,
    refundPaise: row.refund_paise,
    cancellationFeePaise: row.cancellation_fee_paise,
    refunds: row.refunds.map((r) => ({ amountPaise: r.amount_paise, status: r.status })),
    tripId: leg.trip_id,
    origin: leg.trips.origin.origin_city.name,
    destination: leg.trips.origin.dest_city.name,
    pickup: { hubName: leg.pickup.route_hubs.hubs.name, at: leg.pickup.scheduled_at, lat: leg.pickup.route_hubs.hubs.lat, lng: leg.pickup.route_hubs.hubs.lng },
    drop: { hubName: leg.drop.route_hubs.hubs.name, at: leg.drop.scheduled_at, lat: leg.drop.route_hubs.hubs.lat, lng: leg.drop.route_hubs.hubs.lng },
    seats: leg.booking_seats
      .map((s) => ({
        seatCode: s.trip_seats.seat_code,
        passengerName: s.passenger_name,
        passengerGender: s.passenger_gender,
        womenOnlyNeighbours: s.women_only_adjacent,
        pricePaise: s.price_paise,
      }))
      .sort((a, b) => a.seatCode.localeCompare(b.seatCode)),
  };
}

/** The passenger's bookings and holds, newest first. */
export async function fetchMyBookings(client: RoutoClient, userId: string): Promise<BookingSummary[]> {
  const { data, error } = await client
    .from('bookings')
    .select(BOOKING_SELECT)
    .eq('passenger_id', userId)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw error;
  return (data as unknown as BookingRow[]).filter((r) => r.booking_legs.length > 0).map(bookingFrom);
}

export async function fetchBooking(client: RoutoClient, bookingId: string): Promise<BookingSummary | null> {
  const { data, error } = await client.from('bookings').select(BOOKING_SELECT).eq('id', bookingId).maybeSingle();
  if (error) throw error;
  return data === null ? null : bookingFrom(data as unknown as BookingRow);
}
