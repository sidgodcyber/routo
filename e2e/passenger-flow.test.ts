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
import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type RoutoClient, friendlyError } from '../packages/mobile/src/auth.ts';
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
import { authUsers, localStack } from './support/local-stack.ts';
import { clearBookings, must, removeSeededDriver, seedTrip, signIn } from './support/trip-seed.ts';

const stack = localStack();
// phone-otp uses 00005, mobile-auth 00004, partner-flow 00006; this file uses 00007 and 00008.
const NEHA = '9999900007';
const RAVI = '9999900008';

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const service: SupabaseClient<Database> = createClient<Database>(stack.url, stack.serviceRoleKey, noSession);
const neha: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const ravi: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const visitor: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);

const DAY = addDays(indiaToday(), 4);
let driverId = '';
let tripId = '';
let nehaId = '';
let raviId = '';

async function hubIdOf(slug: string): Promise<string> {
  return (await must(service.from('hubs').select('id').eq('slug', slug).single())).id;
}

beforeAll(async () => {
  for (const number of [NEHA, RAVI]) {
    const existing = (await authUsers(stack)).find((u) => u.phone === toStoredPhone(number));
    if (existing) await clearBookings(service, existing.id);
  }
  ({ driverId, tripId } = await seedTrip(service, DAY));
});

afterAll(() => removeSeededDriver(service, stack, driverId, [nehaId, raviId]));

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

