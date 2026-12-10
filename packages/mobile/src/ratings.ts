/**
 * Ratings both ways (D101): the passenger rates the driver, the driver rates
 * each passenger, once per ride, within 14 days of the trip ending. Plain
 * functions over a supabase-js client, so the end-to-end tests run this code.
 */
import type { RoutoClient } from './auth.ts';

export interface MyRating {
  given: { stars: number; comment: string | null; created_at: string } | null;
  can_rate: boolean;
  /** When rating closes; null until the trip has ended. */
  rate_until: string | null;
}

export interface TripRatingRow {
  booking_id: string;
  booking_code: string;
  passenger_names: string | null;
  seats: number;
  stars: number | null;
  can_rate: boolean;
}

export async function rateRide(client: RoutoClient, bookingId: string, stars: number, comment: string): Promise<void> {
  const { error } = await client.rpc('rate_ride', { p_booking_id: bookingId, p_stars: stars, p_comment: comment });
  if (error) throw error;
}

export async function fetchMyRating(client: RoutoClient, bookingId: string): Promise<MyRating> {
  const { data, error } = await client.rpc('my_rating', { p_booking_id: bookingId });
  if (error) throw error;
  return data as unknown as MyRating;
}

/** For the driver after a trip: each booking, with the names on its seats and the rating they gave. */
export async function fetchTripRatings(client: RoutoClient, tripId: string): Promise<TripRatingRow[]> {
  const { data, error } = await client.rpc('trip_ratings', { p_trip_id: tripId });
  if (error) throw error;
  return data ?? [];
}
