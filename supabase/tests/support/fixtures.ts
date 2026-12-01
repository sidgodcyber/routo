/**
 * Builders for test data. They run as the database owner (like server code),
 * so they set things up directly; the tests then act as app clients.
 */
import { randomInt, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { sql } from './db.ts';

/** Runs a query and returns its rows: `sql` for the shared pool, or one transaction's client. */
export type Exec = <Row extends pg.QueryResultRow = Record<string, unknown>>(
  text: string,
  values?: unknown[],
) => Promise<Row[]>;

export function onClient(client: pg.ClientBase): Exec {
  return async (text, values = []) => (await client.query(text, values)).rows;
}

export type LayoutCode = 'sedan_4' | 'suv_6_bench' | 'suv_6_captain' | 'tempo_12';
export type Direction = 'haldwani-delhi' | 'delhi-haldwani';

let phoneCounter = randomInt(1_000_000, 9_000_000);

export async function createUser(fullName = 'Test User'): Promise<string> {
  phoneCounter += 1;
  const phone = `9198${String(phoneCounter).padStart(8, '0')}`;
  // Real Supabase gives auth.users.id no default; GoTrue always supplies it.
  const [row] = await sql<{ id: string }>(
    'insert into auth.users (id, phone) values (gen_random_uuid(), $1) returning id',
    [phone],
  );
  await sql('update public.profiles set full_name = $2 where id = $1', [row!.id, fullName]);
  return row!.id;
}

export async function createAdmin(): Promise<string> {
  const id = await createUser('Test Admin');
  await sql(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [id]);
  return id;
}

function randomRegistration(): string {
  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const pick = () => letters[randomInt(letters.length)]!;
  return `UK04${pick()}${pick()}${String(randomInt(1000, 9999))}`;
}

/** A driver row in draft, with no documents. */
export async function createDraftDriver(name = 'Test Driver'): Promise<string> {
  const id = await createUser(name);
  await sql('insert into public.drivers (user_id, display_name) values ($1, $2)', [id, name]);
  return id;
}

/** A file in the driver's own folder of the kyc-documents bucket, as the app names uploads. */
export function kycPath(driverId: string, ext = 'jpg'): string {
  return `${driverId}/${randomUUID()}.${ext}`;
}

export async function addApprovedDoc(
  driverId: string,
  docType: string,
  vehicleId: string | null = null,
  expiresOn: string | null = null,
): Promise<void> {
  await sql(
    `insert into public.driver_documents (driver_id, vehicle_id, doc_type, storage_path, status, expires_on)
     values ($1, $2, $3, $4, 'approved', $5)`,
    [driverId, vehicleId, docType, kycPath(driverId), expiresOn],
  );
}

export async function createApprovedDriver(name = 'Test Driver'): Promise<string> {
  const id = await createDraftDriver(name);
  for (const doc of ['driving_licence', 'police_verification', 'photo']) {
    await addApprovedDoc(id, doc);
  }
  await sql(`update public.drivers set kyc_status = 'approved' where user_id = $1`, [id]);
  return id;
}

export async function createVehicle(
  driverId: string,
  { layout = 'suv_6_bench' as LayoutCode, approve = true } = {},
): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `insert into public.vehicles (driver_id, registration_number, make, model, layout_id)
     select $1, $2, 'Toyota', 'Innova Crysta', l.id from public.seat_layouts l where l.code = $3
     returning id`,
    [driverId, randomRegistration(), layout],
  );
  const vehicleId = row!.id;
  if (approve) {
    for (const doc of ['vehicle_rc', 'permit', 'insurance']) {
      await addApprovedDoc(driverId, doc, vehicleId);
    }
    await sql(`update public.vehicles set status = 'approved' where id = $1`, [vehicleId]);
  }
  return vehicleId;
}

export async function routeId(direction: Direction = 'haldwani-delhi'): Promise<string> {
  const [origin, dest] = direction.split('-');
  const [row] = await sql<{ id: string }>(
    `select r.id from public.routes r
     join public.cities o on o.id = r.origin_city_id
     join public.cities d on d.id = r.dest_city_id
     where o.slug = $1 and d.slug = $2`,
    [origin, dest],
  );
  return row!.id;
}

export async function hubId(slug: string): Promise<string> {
  const [row] = await sql<{ id: string }>('select id from public.hubs where slug = $1', [slug]);
  return row!.id;
}

export function hoursFromNow(hours: number): Date {
  return new Date(Date.now() + hours * 3_600_000);
}

export interface TripOptions {
  direction?: Direction;
  departureAt?: Date;
  basePricePaise?: number;
  bookingMode?: 'seat' | 'whole_vehicle';
  wholeVehiclePricePaise?: number;
  isReturnDeal?: boolean;
  publish?: boolean;
}

/** Inserts a draft trip with every hub of its route as a stop, then publishes it. */
export async function createTrip(driverId: string, vehicleId: string, options: TripOptions = {}): Promise<string> {
  const {
    direction = 'haldwani-delhi',
    departureAt = hoursFromNow(72),
    bookingMode = 'seat',
    basePricePaise = bookingMode === 'seat' ? 65_000 : null,
    wholeVehiclePricePaise = null,
    isReturnDeal = false,
    publish = true,
  } = options;

  const route = await routeId(direction);
  const [trip] = await sql<{ id: string }>(
    `insert into public.trips
       (driver_id, vehicle_id, route_id, booking_mode, departure_at,
        base_seat_price_paise, whole_vehicle_price_paise, is_return_deal)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning id`,
    [driverId, vehicleId, route, bookingMode, departureAt, basePricePaise, wholeVehiclePricePaise, isReturnDeal],
  );
  const tripId = trip!.id;

  await addAllStops(tripId);

  if (publish) {
    await sql(`update public.trips set status = 'scheduled' where id = $1`, [tripId]);
  }
  return tripId;
}

export async function addAllStops(tripId: string): Promise<void> {
  await sql(
    `insert into public.trip_stops (trip_id, route_id, hub_id, kind, seq, scheduled_at)
     select t.id, t.route_id, rh.hub_id, rh.kind, rh.seq, t.departure_at + make_interval(mins => rh.offset_minutes)
     from public.trips t
     join public.route_hubs rh on rh.route_id = t.route_id
     where t.id = $1`,
    [tripId],
  );
}

export interface SeatRow {
  id: string;
  seat_no: number;
  seat_code: string;
  seat_class: string;
  price_paise: number;
  status: string;
}

export async function tripSeats(tripId: string): Promise<SeatRow[]> {
  return sql<SeatRow & Record<string, unknown>>(
    `select id, seat_no, seat_code, seat_class, price_paise, status
     from public.trip_seats where trip_id = $1 order by seat_no`,
    [tripId],
  );
}

export async function tripStop(tripId: string, hubSlug: string): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `select s.id from public.trip_stops s join public.hubs h on h.id = s.hub_id
     where s.trip_id = $1 and h.slug = $2`,
    [tripId, hubSlug],
  );
  return row!.id;
}

export interface SeatPrice {
  pricePaise: number;
  farePaise: number;
  gstPaise: number;
  commissionPaise: number;
}

/**
 * Writes a booking, one leg and its seats directly, as the phase 4 booking
 * function will. Amounts are split with the shared fare logic by the caller.
 */
export async function insertBooking(
  params: {
    passengerId: string;
    tripId: string;
    pickupHub: string;
    dropHub: string;
    seats: { tripSeatId: string; name: string; gender?: string; price: SeatPrice }[];
    status?: string;
  },
  exec: Exec = sql,
): Promise<{ bookingId: string; legId: string }> {
  const { passengerId, tripId, pickupHub, dropHub, seats, status = 'confirmed' } = params;
  const sum = (key: keyof SeatPrice) => seats.reduce((acc, s) => acc + s.price[key], 0);
  const total = sum('pricePaise');
  const fare = sum('farePaise');
  const gst = sum('gstPaise');
  const commission = sum('commissionPaise');
  const pickupStop = await tripStop(tripId, pickupHub);
  const dropStop = await tripStop(tripId, dropHub);

  const [booking] = await exec<{ id: string }>(
    `insert into public.bookings
       (passenger_id, status, total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise,
        gst_rate_bps, commission_bps, hold_expires_at, confirmed_at)
     values ($1, $2::public.booking_status, $3, $4, $5, $6, $7, 500, 1200, now() + interval '8 minutes',
             case when $2::public.booking_status = 'confirmed' then now() end)
     returning id`,
    [passengerId, status, total, fare, gst, commission, fare - commission],
  );
  const bookingId = booking!.id;

  const [leg] = await exec<{ id: string }>(
    `insert into public.booking_legs
       (booking_id, trip_id, pickup_stop_id, drop_stop_id,
        total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     returning id`,
    [bookingId, tripId, pickupStop, dropStop, total, fare, gst, commission, fare - commission],
  );
  const legId = leg!.id;

  for (const seat of seats) {
    await exec(
      `insert into public.booking_seats
         (booking_leg_id, trip_id, trip_seat_id, passenger_name, passenger_gender,
          price_paise, fare_paise, gst_paise, commission_paise)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        legId,
        tripId,
        seat.tripSeatId,
        seat.name,
        seat.gender ?? 'male',
        seat.price.pricePaise,
        seat.price.farePaise,
        seat.price.gstPaise,
        seat.price.commissionPaise,
      ],
    );
    await exec(
      `update public.trip_seats set status = 'booked', booking_id = $2 where id = $1`,
      [seat.tripSeatId, bookingId],
    );
  }

  return { bookingId, legId };
}
