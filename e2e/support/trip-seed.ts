/**
 * A published trip for passenger tests, set up with the service role: an
 * approved driver and vehicle, as Phase 3's partner-flow test makes through
 * the apps. Shared by passenger-flow and payments-flow.
 */
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type RoutoClient, requestOtp, saveProfile, verifyOtp } from '../../packages/mobile/src/auth.ts';
import type { Database } from '../../packages/shared/src/database.types.ts';
import { type LocalStack, deleteAuthUser } from './local-stack.ts';

type Service = SupabaseClient<Database>;

export async function must<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw error;
  if (data === null || data === undefined) throw new Error('expected a row');
  return data;
}

/** For writes, which return no rows. */
export async function ok(p: PromiseLike<{ error: unknown }>): Promise<void> {
  const { error } = await p;
  if (error) throw error;
}

/** Removes a passenger's bookings, with their payments and refunds, freeing any seats they held. */
export async function clearBookings(service: Service, userId: string): Promise<void> {
  const bookings = await must(service.from('bookings').select('id').eq('passenger_id', userId));
  const ids = bookings.map((b) => b.id);
  if (ids.length === 0) return;
  await ok(service.from('trip_seats').update({ status: 'available', booking_id: null, held_until: null }).in('booking_id', ids));
  await ok(service.from('refunds').delete().in('booking_id', ids));
  await ok(service.from('payments').delete().in('booking_id', ids));
  await ok(service.from('bookings').delete().in('id', ids));
}

/** An approved driver and vehicle (Toyota Innova Crysta, 6 seats) with one published trip leaving Kathgodam at 05:00 on `day`. */
export async function seedTrip(service: Service, day: string): Promise<{ driverId: string; tripId: string; registration: string }> {
  const phone = `9198${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
  const { data: created, error } = await service.auth.admin.createUser({ phone, phone_confirm: true });
  if (error) throw error;
  const driverId = created.user.id;
  const nextYear = `${Number(day.slice(0, 4)) + 1}-12-31`;
  await ok(service.from('profiles').update({ full_name: 'Mohan Bisht', gender: 'male' }).eq('id', driverId));
  await ok(service.from('drivers').insert({ user_id: driverId, display_name: 'Mohan Bisht' }));

  const doc = (doc_type: Database['public']['Enums']['kyc_doc_type'], vehicle_id: string | null = null) => ({
    driver_id: driverId,
    vehicle_id,
    doc_type,
    storage_path: `${driverId}/${randomUUID()}.jpg`,
    status: 'approved' as const,
    expires_on: nextYear,
  });
  await ok(service.from('driver_documents').insert([doc('driving_licence'), doc('police_verification'), doc('photo')]));
  await ok(service.from('drivers').update({ kyc_status: 'approved' }).eq('user_id', driverId));

  const layout = await must(service.from('seat_layouts').select('id').eq('code', 'suv_6_bench').single());
  const registration = `UK04TC${String(1000 + Math.floor(Math.random() * 9000))}`;
  const vehicle = await must(
    service
      .from('vehicles')
      .insert({ driver_id: driverId, registration_number: registration, make: 'Toyota', model: 'Innova Crysta', color: 'White', layout_id: layout.id })
      .select('id')
      .single(),
  );
  await ok(service.from('driver_documents').insert([doc('vehicle_rc', vehicle.id), doc('permit', vehicle.id), doc('insurance', vehicle.id)]));
  await ok(service.from('vehicles').update({ status: 'approved' }).eq('id', vehicle.id));

  const routes = await must(
    service.from('routes').select('id, origin:cities!routes_origin_city_id_fkey(slug), route_hubs(hub_id, kind, seq, offset_minutes)'),
  );
  type Route = { id: string; origin: { slug: string }; route_hubs: { hub_id: string; kind: 'pickup' | 'drop'; seq: number; offset_minutes: number }[] };
  const outbound = (routes as unknown as Route[]).find((r) => r.origin.slug === 'haldwani')!;
  const departure = new Date(`${day}T05:00:00+05:30`);
  // booking_closes_at is required by the type but set by the database from the departure time.
  const trip = await must(
    service
      .from('trips')
      .insert({
        driver_id: driverId,
        vehicle_id: vehicle.id,
        route_id: outbound.id,
        departure_at: departure.toISOString(),
        base_seat_price_paise: 65_000,
        booking_closes_at: departure.toISOString(),
      })
      .select('id')
      .single(),
  );
  await ok(
    service.from('trip_stops').insert(
      outbound.route_hubs.map((h) => ({
        trip_id: trip.id,
        route_id: outbound.id,
        hub_id: h.hub_id,
        kind: h.kind,
        seq: h.seq,
        scheduled_at: new Date(departure.getTime() + h.offset_minutes * 60_000).toISOString(),
      })),
    ),
  );
  await ok(service.from('trips').update({ status: 'scheduled' }).eq('id', trip.id));
  return { driverId, tripId: trip.id, registration };
}

/** Removes the seeded driver, their trips and vehicle, and the given passengers' bookings. */
export async function removeSeededDriver(service: Service, stack: LocalStack, driverId: string, passengerIds: readonly string[]): Promise<void> {
  if (driverId === '') return;
  for (const id of passengerIds) if (id !== '') await clearBookings(service, id);
  await ok(service.from('trips').delete().eq('driver_id', driverId));
  await ok(service.from('vehicles').delete().eq('driver_id', driverId));
  await ok(service.from('drivers').delete().eq('user_id', driverId));
  await deleteAuthUser(stack, driverId);
}

/** Signs in with a test number and code 123456, as the apps do, and saves the profile. */
export async function signIn(client: RoutoClient, number: string, fullName: string, gender: 'female' | 'male'): Promise<string> {
  await requestOtp(client, number);
  await verifyOtp(client, number, '123456');
  const { data } = await client.auth.getUser();
  await saveProfile(client, data.user!.id, { fullName, gender });
  return data.user!.id;
}
