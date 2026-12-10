/**
 * Looking up bookings and trips for support (D86): by booking code, phone
 * number or registration, and a day's trips. Read-only views; the database
 * answers only for admins.
 */
import { z } from 'zod';
import type { AdminClient } from './kyc-review.ts';
import { supabaseEnv } from './env.ts';

export interface FoundBooking {
  id: string;
  code: string;
  status: BookingStatus;
  passengerName: string | null;
  passengerPhone: string | null;
  tripId: string;
  tripLabel: string | null;
  departureAt: string;
  seats: number;
  totalPaise: number;
}

export type BookingStatus = 'pending_payment' | 'confirmed' | 'completed' | 'cancelled' | 'expired';

export const BOOKING_PILL: Record<BookingStatus, { label: string; className: string }> = {
  pending_payment: { label: 'Not paid', className: 'pill' },
  confirmed: { label: 'Paid', className: 'pill pos' },
  completed: { label: 'Travelled', className: 'pill pos' },
  cancelled: { label: 'Cancelled', className: 'pill neg' },
  expired: { label: 'Hold ran out', className: 'pill' },
};

export const TRIP_PILL: Record<string, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'pill' },
  scheduled: { label: 'Taking bookings', className: 'pill' },
  booking_closed: { label: 'Bookings closed', className: 'pill warn' },
  in_progress: { label: 'On the road', className: 'pill pos' },
  completed: { label: 'Ended', className: 'pill' },
  cancelled: { label: 'Cancelled', className: 'pill neg' },
};

export async function searchBookings(client: AdminClient, query: string): Promise<FoundBooking[]> {
  const { data, error } = await client.rpc('booking_search', { p_query: query });
  if (error) throw error;
  return (data ?? []).map((b) => ({
    id: b.id,
    code: b.code,
    status: b.status,
    passengerName: b.passenger_name,
    passengerPhone: b.passenger_phone,
    tripId: b.trip_id,
    tripLabel: b.trip_label,
    departureAt: b.departure_at,
    seats: b.seats,
    totalPaise: b.total_paise,
  }));
}

const linkSchema = z.object({ id: z.string(), status: z.string(), created_at: z.string(), category: z.string().optional() });

const bookingSchema = z.object({
  id: z.string(),
  code: z.string(),
  status: z.enum(['pending_payment', 'confirmed', 'completed', 'cancelled', 'expired']),
  passenger_id: z.string(),
  passenger_name: z.string().nullable(),
  passenger_phone: z.string().nullable(),
  contact_phone: z.string().nullable(),
  total_paise: z.number(),
  fare_paise: z.number(),
  gst_paise: z.number(),
  commission_paise: z.number(),
  cancellation_fee_paise: z.number(),
  refund_paise: z.number(),
  created_at: z.string(),
  confirmed_at: z.string().nullable(),
  cancelled_at: z.string().nullable(),
  cancelled_by: z.string().nullable(),
  cancel_reason: z.string().nullable(),
  trip_id: z.string(),
  trip_label: z.string().nullable(),
  trip_status: z.string(),
  departure_at: z.string(),
  pickup: z.string(),
  pickup_at: z.string(),
  drop: z.string(),
  seats: z.array(
    z.object({
      seat_code: z.string(),
      name: z.string(),
      status: z.enum(['active', 'cancelled', 'released']),
      price_paise: z.number(),
      refund_paise: z.number(),
      fee_paise: z.number(),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      provider_payment_id: z.string().nullable(),
      amount_paise: z.number(),
      status: z.enum(['created', 'authorized', 'captured', 'failed']),
      method: z.string().nullable(),
      captured_at: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
  refunds: z.array(
    z.object({
      id: z.string(),
      amount_paise: z.number(),
      reason: z.string(),
      status: z.enum(['pending', 'processed', 'failed']),
      note: z.string().nullable(),
      provider_refund_id: z.string().nullable(),
      created_at: z.string(),
      processed_at: z.string().nullable(),
      by: z.string().nullable(),
      driver_at_fault: z.boolean(),
    }),
  ),
  refundable_paise: z.number(),
  complaints: z.array(linkSchema),
  sos: z.array(linkSchema),
});

export type BookingView = z.infer<typeof bookingSchema>;

export async function fetchBooking(client: AdminClient, id: string): Promise<BookingView | null> {
  const { data, error } = await client.rpc('booking_admin_view', { p_id: id });
  if (error) throw error;
  return data === null ? null : bookingSchema.parse(data);
}

const bookingRatingsSchema = z.object({
  ratings: z.array(
    z.object({
      direction: z.enum(['passenger_to_driver', 'driver_to_passenger']),
      stars: z.number().int(),
      comment: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
  passenger: z.object({ avg: z.number().nullable(), count: z.number().int() }),
});

export type BookingRatings = z.infer<typeof bookingRatingsSchema>;

/** The ratings given on a booking, both ways, and the passenger's average from drivers (D101). */
export async function fetchBookingRatings(client: AdminClient, id: string): Promise<BookingRatings> {
  const { data, error } = await client.rpc('booking_ratings_admin', { p_booking_id: id });
  if (error) throw error;
  return bookingRatingsSchema.parse(data);
}

export interface DayTrip {
  id: string;
  label: string | null;
  status: string;
  departureAt: string;
  driverName: string;
  driverPhone: string | null;
  registration: string;
  seatsTotal: number;
  seatsBooked: number;
  lastPositionAt: string | null;
}

export async function fetchTripsOnDay(client: AdminClient, day: string): Promise<DayTrip[]> {
  const { data, error } = await client.rpc('trips_on_day', { p_day: day });
  if (error) throw error;
  return (data ?? []).map((t) => ({
    id: t.id,
    label: t.label,
    status: t.status,
    departureAt: t.departure_at,
    driverName: t.driver_name,
    driverPhone: t.driver_phone,
    registration: t.registration,
    seatsTotal: t.seats_total,
    seatsBooked: t.seats_booked,
    lastPositionAt: t.last_position_at,
  }));
}

const tripSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  status: z.string(),
  departure_at: z.string(),
  booking_closes_at: z.string(),
  started_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  cancelled_at: z.string().nullable(),
  cancel_reason: z.string().nullable(),
  driver_id: z.string(),
  driver_name: z.string(),
  driver_phone: z.string().nullable(),
  vehicle_id: z.string(),
  registration: z.string(),
  vehicle: z.string(),
  stops: z.array(z.object({ hub: z.string(), kind: z.enum(['pickup', 'drop']), at: z.string() })),
  bookings: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      status: z.enum(['pending_payment', 'confirmed', 'completed', 'cancelled', 'expired']),
      passenger_name: z.string().nullable(),
      passenger_phone: z.string().nullable(),
      seats: z.string().nullable(),
      total_paise: z.number(),
    }),
  ),
  selfie_path: z.string().nullable(),
  selfie_at: z.string().nullable(),
  selfie_match: z.string().nullable(),
  position: z.object({ lat: z.number(), lng: z.number(), at: z.string() }).nullable(),
  positions: z.number(),
  sos: z.array(linkSchema),
  complaints: z.array(linkSchema),
});

export type TripView = z.infer<typeof tripSchema>;

export async function fetchTrip(client: AdminClient, id: string): Promise<TripView | null> {
  const { data, error } = await client.rpc('trip_admin_view', { p_id: id });
  if (error) throw error;
  return data === null ? null : tripSchema.parse(data);
}

/** The start-of-trip selfie, for a minute (private bucket; admins may read it). */
export async function selfieUrl(client: AdminClient, path: string): Promise<string | null> {
  const { data } = await client.storage.from('trip-selfies').createSignedUrl(path, 60);
  return data?.signedUrl ?? null;
}

/**
 * A refund staff decide on (D87), through the payments Edge Function, which
 * records it and sends it to Razorpay. Runs with the staff member's own
 * session; the function checks they are an admin.
 */
export async function requestStaffRefund(
  client: AdminClient,
  input: { bookingId: string; amountPaise: number; note: string; driverAtFault: boolean },
): Promise<{ refundStatus: 'processed' | 'pending' | 'failed' }> {
  const env = supabaseEnv();
  if (!env.ok) throw new Error(env.problem);
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (token === undefined) throw Object.assign(new Error('signed out'), { code: 'RT001', message: 'Sign in again.' });

  const response = await fetch(`${env.url}/functions/v1/payments`, {
    method: 'POST',
    headers: { apikey: env.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'staff-refund', ...input }),
    cache: 'no-store',
  });
  const body = (await response.json().catch(() => ({}))) as { error?: string; refundStatus?: 'processed' | 'pending' | 'failed' };
  if (!response.ok || body.refundStatus === undefined) {
    // The function's refusals are written for people, like the database's.
    throw Object.assign(new Error('refused'), { code: 'RT001', message: body.error ?? 'The refund could not be made. Try again.' });
  }
  return { refundStatus: body.refundStatus };
}

export async function markRefundSent(client: AdminClient, refundId: string, reference: string): Promise<void> {
  const { error } = await client.rpc('refund_mark_sent', { p_refund_id: refundId, p_reference: reference });
  if (error) throw error;
}
