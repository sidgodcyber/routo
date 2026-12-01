/**
 * Phase 4 from end to end, on the local stack: two passengers sign in to Routo
 * with phone OTP, search for a trip, open its seat map, and go for the same
 * seats, with the code the app runs (packages/mobile/src/passenger.ts) and
 * the API the app uses.
 *
 * The trip is set up with the service role: an approved driver and vehicle,
 * as Phase 3's partner-flow test makes through the apps. The passengers'
 * bookings are cleared at the start, so the file can be run repeatedly.
 */
import { randomUUID } from 'node:crypto';
import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type RoutoClient, friendlyError, requestOtp, saveProfile, verifyOtp } from '../packages/mobile/src/auth.ts';
import {
  type TripView,
  fetchBooking,
  fetchMyBookings,
  fetchPlaces,
  fetchSeatMap,
  fetchTripView,
  holdSeats,
  releaseHold,
  searchTrips,
} from '../packages/mobile/src/passenger.ts';
import { toStoredPhone } from '../packages/shared/src/auth.ts';
import type { Database } from '../packages/shared/src/database.types.ts';
import { bookingStage, parsePassengers, passengerInputs } from '../packages/shared/src/hold.ts';
import { addDays, indiaDate, indiaToday } from '../packages/shared/src/india-time.ts';
import { parseSearch, placeOptions } from '../packages/shared/src/search.ts';
import type { MapSeat } from '../packages/shared/src/seat-map.ts';
import { authUsers, deleteAuthUser, localStack } from './support/local-stack.ts';

const stack = localStack();
// phone-otp uses 00005, mobile-auth 00004, partner-flow 00006; this file uses 00007 and 00008.
const NEHA = '9999900007';
const RAVI = '9999900008';

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const service: SupabaseClient<Database> = createClient<Database>(stack.url, stack.serviceRoleKey, noSession);
const neha: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const ravi: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const visitor: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw error;
  if (data === null || data === undefined) throw new Error('expected a row');
  return data;
}

/** For writes, which return no rows. */
async function ok(p: PromiseLike<{ error: unknown }>): Promise<void> {
  const { error } = await p;
  if (error) throw error;
}

/** Removes a passenger's bookings, freeing any seats they held. */
async function clearBookings(userId: string) {
  const bookings = await must(service.from('bookings').select('id').eq('passenger_id', userId));
  const ids = bookings.map((b) => b.id);
  if (ids.length === 0) return;
  await ok(service.from('trip_seats').update({ status: 'available', booking_id: null, held_until: null }).in('booking_id', ids));
  await ok(service.from('bookings').delete().in('id', ids));
}

const DAY = addDays(indiaToday(), 4);
const NEXT_YEAR = `${Number(DAY.slice(0, 4)) + 1}-12-31`;
let driverId = '';
let tripId = '';
let nehaId = '';
let raviId = '';

/** An approved driver and vehicle with one published trip leaving Kathgodam at 05:00 on DAY. */
async function seedTrip() {
  const phone = `9198${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
  const { data: created, error } = await service.auth.admin.createUser({ phone, phone_confirm: true });
  if (error) throw error;
  driverId = created.user.id;
  await ok(service.from('profiles').update({ full_name: 'Mohan Bisht', gender: 'male' }).eq('id', driverId));
  await ok(service.from('drivers').insert({ user_id: driverId, display_name: 'Mohan Bisht' }));

  const doc = (doc_type: Database['public']['Enums']['kyc_doc_type'], vehicle_id: string | null = null) => ({
    driver_id: driverId,
    vehicle_id,
    doc_type,
    storage_path: `${driverId}/${randomUUID()}.jpg`,
    status: 'approved' as const,
    expires_on: NEXT_YEAR,
  });
  await ok(service.from('driver_documents').insert([doc('driving_licence'), doc('police_verification'), doc('photo')]));
  await ok(service.from('drivers').update({ kyc_status: 'approved' }).eq('user_id', driverId));

  const layout = await must(service.from('seat_layouts').select('id').eq('code', 'suv_6_bench').single());
  const vehicle = await must(
    service
      .from('vehicles')
      .insert({ driver_id: driverId, registration_number: `UK04TC${String(1000 + Math.floor(Math.random() * 9000))}`, make: 'Toyota', model: 'Innova Crysta', color: 'White', layout_id: layout.id })
      .select('id')
      .single(),
  );
  await ok(service.from('driver_documents').insert([doc('vehicle_rc', vehicle.id), doc('permit', vehicle.id), doc('insurance', vehicle.id)]));
  await ok(service.from('vehicles').update({ status: 'approved' }).eq('id', vehicle.id));

  const route = await must(
    service.from('routes').select('id, origin:cities!routes_origin_city_id_fkey(slug), route_hubs(hub_id, kind, seq, offset_minutes)'),
  );
  const outbound = (route as unknown as { id: string; origin: { slug: string }; route_hubs: { hub_id: string; kind: 'pickup' | 'drop'; seq: number; offset_minutes: number }[] }[]).find(
    (r) => r.origin.slug === 'haldwani',
  )!;
  const departure = new Date(`${DAY}T05:00:00+05:30`);
  // booking_closes_at is required by the type but set by the database from the departure time.
  const trip = await must(
    service
      .from('trips')
      .insert({ driver_id: driverId, vehicle_id: vehicle.id, route_id: outbound.id, departure_at: departure.toISOString(), base_seat_price_paise: 65_000, booking_closes_at: departure.toISOString() })
      .select('id')
      .single(),
  );
  tripId = trip.id;
  await ok(
    service.from('trip_stops').insert(
      outbound.route_hubs.map((h) => ({
        trip_id: tripId,
        route_id: outbound.id,
        hub_id: h.hub_id,
        kind: h.kind,
        seq: h.seq,
        scheduled_at: new Date(departure.getTime() + h.offset_minutes * 60_000).toISOString(),
      })),
    ),
  );
  await ok(service.from('trips').update({ status: 'scheduled' }).eq('id', tripId));
}

async function removeDriver() {
  if (driverId === '') return;
  await clearBookings(nehaId);
  await clearBookings(raviId);
  await ok(service.from('trips').delete().eq('driver_id', driverId));
  await ok(service.from('vehicles').delete().eq('driver_id', driverId));
  await ok(service.from('drivers').delete().eq('user_id', driverId));
  await deleteAuthUser(stack, driverId);
}

async function signIn(client: RoutoClient, number: string, fullName: string, gender: 'female' | 'male') {
  await requestOtp(client, number);
  await verifyOtp(client, number, '123456');
  const { data } = await client.auth.getUser();
  await saveProfile(client, data.user!.id, { fullName, gender });
  return data.user!.id;
}

beforeAll(async () => {
  for (const number of [NEHA, RAVI]) {
    const existing = (await authUsers(stack)).find((u) => u.phone === toStoredPhone(number));
    if (existing) await clearBookings(existing.id);
  }
  await seedTrip();
});

afterAll(removeDriver);

const seat = (seats: MapSeat[], code: string) => seats.find((s) => s.seat_code === code)!;

async function hold(client: RoutoClient, view: TripView, codes: string[], you: { full_name: string; gender: 'female' | 'male' }) {
  const chosen = codes.map((c) => seat(view.seats, c));
  // The first seat is the account holder's; anyone else travelling with them is Asha.
  const inputs = passengerInputs(chosen, you).map((p, i) => (i === 0 ? p : { ...p, name: 'Asha Rawat', gender: 'female' as const }));
  const parsed = parsePassengers(inputs, chosen);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const pickup = view.stops.find((s) => s.hubName === 'Haldwani Bus Stand')!;
  const drop = view.stops.find((s) => s.hubName === 'Anand Vihar ISBT')!;
  return holdSeats(client, { tripId: view.listing.trip_id, pickupStopId: pickup.id, dropStopId: drop.id, passengers: parsed.passengers });
}

describe('a passenger finds the trip', () => {
  let view: TripView;

  it('signs in to Routo with two test numbers', async () => {
    nehaId = await signIn(neha, NEHA, 'Neha Joshi', 'female');
    raviId = await signIn(ravi, RAVI, 'Ravi Kumar', 'male');
    expect(nehaId).not.toBe(raviId);
  });

  it('chooses places and a day, and finds the trip with its times, price and seats', async () => {
    const places = await fetchPlaces(neha);
    const from = placeOptions(places.from).find((p) => p.label === 'Haldwani Bus Stand');
    const to = placeOptions(places.to).find((p) => p.label === 'Anywhere in Delhi');
    const parsed = parseSearch({ from, to, date: DAY, passengers: 2 });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));

    const rides = await searchTrips(neha, parsed.query);
    const ride = rides.find((r) => r.trip_id === tripId);
    expect(ride).toMatchObject({
      pickup_hub_name: 'Haldwani Bus Stand',
      drop_hub_name: 'Anand Vihar ISBT',
      seats_left: 6,
      min_price_paise: 65_000,
      vehicle_model: 'Innova Crysta',
      driver_name: 'Mohan Bisht',
    });
    expect(indiaDate(new Date(ride!.pickup_at))).toBe(DAY);
  });

  it('opens the trip: stops, a seat map of six free seats, and no registration number', async () => {
    view = (await fetchTripView(neha, tripId))!;
    expect(view.listing).toMatchObject({ origin_city: 'Haldwani', dest_city: 'Delhi', registration_number: null });
    expect(view.stops.map((s) => [s.kind, s.hubName])).toEqual([
      ['pickup', 'Kathgodam Railway Station'],
      ['pickup', 'Haldwani Bus Stand'],
      ['pickup', 'Rudrapur Bus Stand'],
      ['drop', 'Anand Vihar ISBT'],
      ['drop', 'Kashmere Gate ISBT'],
    ]);
    expect(view.seats.map((s) => `${s.seat_code}:${s.state}`)).toEqual(['1A:available', '2A:available', '2B:available', '2C:available', '3A:available', '3C:available']);

    const { error } = await visitor.from('vehicles').select('registration_number');
    expect(error?.code).toBe('42501');
  });
});

describe('two passengers go for the same seat', () => {
  it('exactly one of them gets it when they tap Hold at the same moment', async () => {
    const view = (await fetchTripView(neha, tripId))!;
    const results = await Promise.allSettled([
      hold(neha, view, ['3C'], { full_name: 'Neha Joshi', gender: 'female' }),
      hold(ravi, view, ['3C'], { full_name: 'Ravi Kumar', gender: 'male' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(friendlyError(lost.reason)).toBe('Seat 3C was just taken by someone else. Choose another seat.');

    // Clear the winner, so the rest of the file starts from six free seats.
    const winner = results[0]!.status === 'fulfilled' ? neha : ravi;
    const won = (results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<string>).value;
    await releaseHold(winner, won);
    expect(seat(await fetchSeatMap(neha, tripId), '3C').state).toBe('available');
  });

  it('holds two seats for Neha; Ravi sees them taken and cannot hold one', async () => {
    const view = (await fetchTripView(neha, tripId))!;
    const id = await hold(neha, view, ['2A', '2B'], { full_name: 'Neha Joshi', gender: 'female' });

    const booking = (await fetchBooking(neha, id))!;
    expect(bookingStage({ status: booking.status, hold_expires_at: booking.holdExpiresAt, cancel_reason: booking.cancelReason })).toBe('held');
    expect(booking).toMatchObject({
      totalPaise: 130_000,
      origin: 'Haldwani',
      destination: 'Delhi',
      pickup: { hubName: 'Haldwani Bus Stand' },
      drop: { hubName: 'Anand Vihar ISBT' },
    });
    expect(booking.seats.map((s) => [s.seatCode, s.passengerName])).toEqual([
      ['2A', 'Neha Joshi'],
      ['2B', 'Asha Rawat'],
    ]);
    const minutes = (new Date(booking.holdExpiresAt!).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(7);
    expect(minutes).toBeLessThanOrEqual(8);

    expect(seat(await fetchSeatMap(neha, tripId), '2A').state).toBe('yours');
    const raviView = (await fetchTripView(ravi, tripId))!;
    expect(seat(raviView.seats, '2A').state).toBe('taken');

    const error = await hold(ravi, view, ['2B'], { full_name: 'Ravi Kumar', gender: 'male' }).catch((e: unknown) => e);
    expect(friendlyError(error)).toBe('Seat 2B was just taken by someone else. Choose another seat.');

    const rides = await searchTrips(ravi, {
      fromHubIds: [await hubIdOf('haldwani-bus-stand')],
      toHubIds: [await hubIdOf('anand-vihar-isbt')],
      date: DAY,
      passengers: 1,
    });
    expect(rides.find((r) => r.trip_id === tripId)?.seats_left).toBe(4);
  });

  it('lets Neha release the seats, and Ravi takes one', async () => {
    const [mine] = await fetchMyBookings(neha, nehaId);
    await releaseHold(neha, mine!.id);
    const after = (await fetchMyBookings(neha, nehaId))[0]!;
    expect(bookingStage({ status: after.status, hold_expires_at: after.holdExpiresAt, cancel_reason: after.cancelReason })).toBe('released');

    const view = (await fetchTripView(ravi, tripId))!;
    await hold(ravi, view, ['2B'], { full_name: 'Ravi Kumar', gender: 'male' });
    expect(seat(await fetchSeatMap(ravi, tripId), '2B').state).toBe('yours');
  });

  it('keeps seats beside a woman who asked for women-only neighbours for women', async () => {
    const view = (await fetchTripView(neha, tripId))!;
    const chosen = [seat(view.seats, '3A')];
    const inputs = passengerInputs(chosen, { full_name: 'Neha Joshi', gender: 'female' }).map((p) => ({ ...p, womenOnlyNeighbours: true }));
    const parsed = parsePassengers(inputs, chosen);
    if (!parsed.ok) throw new Error('form');
    const pickup = view.stops.find((s) => s.hubName === 'Haldwani Bus Stand')!;
    const drop = view.stops.find((s) => s.hubName === 'Kashmere Gate ISBT')!;
    await holdSeats(neha, { tripId, pickupStopId: pickup.id, dropStopId: drop.id, passengers: parsed.passengers });

    const ravisMap = await fetchSeatMap(ravi, tripId);
    expect(seat(ravisMap, '3C').women_only).toBe(true);
    // The app's form stops him first…
    const form = parsePassengers(passengerInputs([seat(ravisMap, '3C')], { full_name: 'Ravi Kumar', gender: 'male' }), ravisMap);
    expect(form).toEqual({ ok: false, errors: [{ gender: 'Seat 3C is for women only on this trip. Choose another seat.' }] });

    // …and the database refuses even when the form is skipped.
    const error = await holdSeats(ravi, {
      tripId,
      pickupStopId: pickup.id,
      dropStopId: drop.id,
      passengers: [{ seat_id: seat(ravisMap, '3C').seat_id, name: 'Ravi Kumar', gender: 'male', women_only_adjacent: false }],
    }).catch((e: unknown) => e);
    expect(friendlyError(error)).toBe('Seat 3C is next to a woman who asked for women-only neighbours. Choose another seat.');
  });
});

async function hubIdOf(slug: string): Promise<string> {
  return (await must(service.from('hubs').select('id').eq('slug', slug).single())).id;
}
