/**
 * Phase 6 end to end on the local stack, with the code the apps run
 * (packages/mobile/src/trips.ts): a paid passenger, bookings closing, the
 * driver's passenger list, a selfie uploaded to Storage, the trip started,
 * location shared, the passenger and their family following it, an SOS, and
 * the trip ended with the driver's earnings in the ledger.
 *
 * The ledger can never be edited (D29), so the accounts a run creates cannot
 * be deleted afterwards: each run makes fresh ones, signed in with a password
 * instead of a test number.
 */
import { deflateSync, crc32 } from 'node:zlib';
import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RoutoClient } from '../packages/mobile/src/auth.ts';
import { fetchMyComplaints, raiseComplaint } from '../packages/mobile/src/complaints.ts';
import { fetchEarnings } from '../packages/mobile/src/earnings.ts';
import { fetchTripView, holdSeats } from '../packages/mobile/src/passenger.ts';
import { fetchMyRating, fetchTripRatings, rateRide } from '../packages/mobile/src/ratings.ts';
import {
  SELFIE_BUCKET,
  createShareLink,
  endTrip,
  fetchManifest,
  fetchTripLive,
  raiseSos,
  sendLocations,
  startTrip,
  uploadSelfie,
} from '../packages/mobile/src/trips.ts';
import type { Database } from '../packages/shared/src/database.types.ts';
import { addDays, indiaToday } from '../packages/shared/src/india-time.ts';
import { localStack } from './support/local-stack.ts';
import { must, ok, seedTrip } from './support/trip-seed.ts';

const stack = localStack();
const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const service: SupabaseClient<Database> = createClient<Database>(stack.url, stack.serviceRoleKey, noSession);
const driver: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const passenger: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const family: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);

/** A real 1 by 1 PNG, so the selfie passes the photo check. */
function onePixelPng(): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.from([0, 11, 77, 63]))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

async function signInWithNewPassword(client: RoutoClient, userId: string, phone: string) {
  const password = `e2e-${crypto.randomUUID()}`;
  const { error } = await service.auth.admin.updateUserById(userId, { password });
  if (error) throw error;
  const signedIn = await client.auth.signInWithPassword({ phone, password });
  if (signedIn.error) throw signedIn.error;
}

let driverId = '';
let tripId = '';
let registration = '';
let passengerId = '';
let bookingId = '';

beforeAll(async () => {
  ({ driverId, tripId, registration } = await seedTrip(service, addDays(indiaToday(), 4)));
  const driverPhone = (await service.auth.admin.getUserById(driverId)).data.user!.phone!;
  await signInWithNewPassword(driver, driverId, driverPhone);

  const phone = `9197${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
  const { data, error } = await service.auth.admin.createUser({ phone, phone_confirm: true });
  if (error) throw error;
  passengerId = data.user.id;
  await ok(service.from('profiles').update({ full_name: 'Neha Joshi', gender: 'female' }).eq('id', passengerId));
  await signInWithNewPassword(passenger, passengerId, phone);

  // A seat held in Routo and paid for (Razorpay is Phase 5's business; here its result is recorded directly).
  const view = (await fetchTripView(passenger, tripId))!;
  const seat = view.seats.find((s) => s.seat_code === '2A')!;
  bookingId = await holdSeats(passenger, {
    tripId,
    pickupStopId: view.stops.find((s) => s.hubName === 'Haldwani Bus Stand')!.id,
    dropStopId: view.stops.find((s) => s.hubName === 'Anand Vihar ISBT')!.id,
    passengers: [{ seat_id: seat.seat_id, name: 'Neha Joshi', gender: 'female', women_only_adjacent: false }],
  });
  const order = `order_e2e_${Date.now()}`;
  await ok(service.rpc('payment_record_order', { p_booking_id: bookingId, p_order_id: order, p_amount_paise: 65_000 }));
  await ok(service.rpc('payment_confirm', { p_order_id: order, p_payment_id: `pay_${order}`, p_amount_paise: 65_000 }));

  // The trip now leaves in 20 minutes: bookings closed 40 minutes ago.
  await ok(service.from('trips').update({ departure_at: new Date(Date.now() + 20 * 60_000).toISOString() }).eq('id', tripId));
});

describe('a whole trip', () => {
  it('the driver sees the final passenger list once bookings have closed', async () => {
    const manifest = await fetchManifest(driver, tripId);
    expect(manifest.final).toBe(true);
    expect(manifest.passengers.map((p) => [p.seat_code, p.passenger_name, p.pickup_hub])).toEqual([['2A', 'Neha Joshi', 'Haldwani Bus Stand']]);
  });

  it('starts with a selfie in the driver\'s private folder', async () => {
    const path = await uploadSelfie(driver, driverId, tripId, onePixelPng());
    expect(path.startsWith(`${driverId}/`)).toBe(true);
    await startTrip(driver, tripId, path);
    const { data: trip } = await service.from('trips').select('status').eq('id', tripId).single();
    expect(trip?.status).toBe('in_progress');

    // Passengers cannot see the driver's selfie; the driver can.
    expect((await passenger.storage.from(SELFIE_BUCKET).download(path)).error).not.toBeNull();
    expect((await driver.storage.from(SELFIE_BUCKET).download(path)).error).toBeNull();
  });

  it('shares location, which the passenger and their family follow', async () => {
    const now = Date.now();
    const sent = await sendLocations(driver, tripId, [
      { lat: 29.21, lng: 79.51, accuracy_m: 8, speed_mps: 12, heading: 200, recorded_at: new Date(now - 15_000).toISOString() },
      { lat: 29.15, lng: 79.49, accuracy_m: 8, speed_mps: 15, heading: 200, recorded_at: new Date(now).toISOString() },
    ]);
    expect(sent).toBe(2);

    const live = await fetchTripLive(passenger, tripId);
    expect(live).toMatchObject({ status: 'in_progress', position: { lat: 29.15, lng: 79.49 } });
    expect(live.trail).toHaveLength(2);

    const link = await createShareLink(passenger, bookingId);
    const { data: page } = await family.rpc('share_link_view', { p_token: link.token });
    expect(page).toMatchObject({
      origin: 'Haldwani',
      destination: 'Delhi',
      vehicle: { registration },
      live: { status: 'in_progress', position: { lat: 29.15 } },
    });
  });

  it('raises an SOS tied to the trip', async () => {
    const id = await raiseSos(passenger, { bookingId, lat: 29.15, lng: 79.49, message: 'Test alert from the end-to-end tests' });
    const alert = await must(service.from('sos_alerts').select('status, trip_id').eq('id', id).single());
    expect(alert).toEqual({ status: 'open', trip_id: tripId });
    // Resolved straight away, so it does not sit in the dashboard's list.
    await ok(service.from('sos_alerts').update({ status: 'resolved', resolved_at: new Date().toISOString(), resolution_note: 'End-to-end test' }).eq('id', id));
  });

  it('ends: the booking completes and the driver\'s earnings are in the ledger', async () => {
    await endTrip(driver, tripId);
    const { data: booking } = await service.from('bookings').select('status').eq('id', bookingId).single();
    expect(booking?.status).toBe('completed');
    const entries = await must(service.from('ledger_entries').select('entry_type, amount_paise').eq('trip_id', tripId).order('id'));
    expect(entries.map((e) => e.entry_type)).toEqual(['trip_fare', 'commission']);
    expect(entries[0]!.amount_paise).toBeGreaterThan(0);
    expect(entries[1]!.amount_paise).toBeLessThan(0);

    const live = await fetchTripLive(passenger, tripId);
    expect(live.status).toBe('completed');
  });

  it('shows the driver their fares and commission in Earnings, by trip (D99)', async () => {
    const earnings = await fetchEarnings(driver);
    const forTrip = earnings.entries.filter((e) => e.trip_id === tripId);
    expect(forTrip.map((e) => e.entry_type).sort()).toEqual(['commission', 'trip_fare']);
    expect(forTrip[0]!.trip_label).toMatch(/ to /);
    expect(earnings.unsettled_paise).toBe(forTrip.reduce((sum, e) => sum + e.amount_paise, 0));
  });

  it('is rated both ways, once each (D101)', async () => {
    expect(await fetchMyRating(passenger, bookingId)).toMatchObject({ given: null, can_rate: true });
    await rateRide(passenger, bookingId, 5, 'On time and careful');
    expect(await fetchMyRating(passenger, bookingId)).toMatchObject({ given: { stars: 5, comment: 'On time and careful' }, can_rate: false });
    await expect(rateRide(passenger, bookingId, 1, '')).rejects.toMatchObject({ message: 'You have already rated this ride.' });

    const before = await fetchTripRatings(driver, tripId);
    expect(before).toEqual([expect.objectContaining({ booking_id: bookingId, passenger_names: 'Neha Joshi', seats: 1, stars: null, can_rate: true })]);
    await rateRide(driver, bookingId, 4, '');
    expect((await fetchTripRatings(driver, tripId))[0]).toMatchObject({ stars: 4, can_rate: false });

    const { data: record } = await service.from('drivers').select('rating_avg, rating_count').eq('user_id', driverId).single();
    expect(record).toEqual({ rating_avg: 5, rating_count: 1 });
  });

  it('takes a complaint from each side, each seeing only their own (D102)', async () => {
    await raiseComplaint(passenger, bookingId, 'vehicle_condition', 'The AC did not work for the whole ride.');
    await raiseComplaint(driver, bookingId, 'passenger_behaviour', 'The passenger was 20 minutes late to the pickup.');
    const mine = await fetchMyComplaints(passenger);
    expect(mine.filter((c) => c.booking_id === bookingId)).toEqual([
      expect.objectContaining({ category: 'vehicle_condition', status: 'open', resolution: null, trip_label: expect.stringMatching(/ to /) }),
    ]);
    const theirs = await fetchMyComplaints(driver);
    expect(theirs.filter((c) => c.booking_id === bookingId).map((c) => c.category)).toEqual(['passenger_behaviour']);
    await expect(raiseComplaint(passenger, bookingId, 'other', 'Sending the same thing again.')).rejects.toMatchObject({
      message: 'You already have an open complaint about this booking. We will reply to that one.',
    });
  });
});
