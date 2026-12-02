/**
 * The brief's business rules, enforced by the database itself. Every test
 * here runs as the database owner, which skips row level security: these
 * are the guarantees that hold even for server code and admin scripts.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { splitPrice } from '../../packages/shared/src/fare.ts';
import { randomInt } from 'node:crypto';
import { ERR, as, closeDb, db, pgError, sql, user } from './support/db.ts';
import {
  addAllStops,
  addApprovedDoc,
  createApprovedDriver,
  createDraftDriver,
  createTrip,
  createUser,
  createVehicle,
  hoursFromNow,
  insertBooking,
  routeId,
  tripSeats,
} from './support/fixtures.ts';

afterAll(closeDb);

const rates = { gstRateBps: 500, commissionBps: 1200 };

describe('rule 1: commercial vehicles, at most 6 bookable seats', () => {
  it('refuses a private-plate vehicle', async () => {
    const driver = await createApprovedDriver();
    const err = await pgError(
      sql(
        `insert into public.vehicles (driver_id, registration_number, plate_type, make, model, layout_id)
         select $1, 'UK04AB1111', 'private', 'Maruti', 'Ertiga', id from public.seat_layouts where code = 'suv_6_bench'`,
        [driver],
      ),
    );
    expect(err.code).toBe(ERR.checkViolation);
    expect(err.constraint).toBe('vehicles_commercial_only');
  });

  it('refuses to turn an existing vehicle into a private one', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const err = await pgError(sql(`update public.vehicles set plate_type = 'private' where id = $1`, [vehicle]));
    expect(err.constraint).toBe('vehicles_commercial_only');
  });

  it('generates exactly the layout\'s seats for a trip', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { layout: 'suv_6_bench' });
    const trip = await createTrip(driver, vehicle);
    const seats = await tripSeats(trip);
    expect(seats.map((s) => s.seat_code)).toEqual(['1A', '2A', '2B', '2C', '3A', '3C']);
    expect(seats.every((s) => s.price_paise === 65_000 && s.status === 'available')).toBe(true);
  });

  it('refuses a seventh seat on a trip, even from server code', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { layout: 'suv_6_bench' });
    const trip = await createTrip(driver, vehicle);
    const err = await pgError(
      sql(
        `insert into public.trip_seats (trip_id, seat_no, seat_code, seat_class, row_no, col_no, price_paise)
         values ($1, 7, '3B', 'third_row', 3, 2, 65000)`,
        [trip],
      ),
    );
    expect(err.code).toBe(ERR.checkViolation);
  });

  it('refuses a seventh seat with every trigger switched off: the CHECK constraint alone holds', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { layout: 'suv_6_bench' });
    const trip = await createTrip(driver, vehicle);
    const client = await db().connect();
    try {
      await client.query('begin');
      // `replica` disables ordinary triggers for this session: only constraints remain.
      await client.query('set local session_replication_role = replica');
      const err = await pgError(
        client.query(
          `insert into public.trip_seats (trip_id, seat_no, seat_code, seat_class, row_no, col_no, price_paise)
           values ($1, 7, '3B', 'third_row', 3, 2, 65000)`,
          [trip],
        ),
      );
      expect(err.code).toBe(ERR.checkViolation);
      expect(err.constraint).toBe('trip_seats_max_six');
    } finally {
      await client.query('rollback');
      client.release();
    }
  });

  it('refuses a seat that is not in the vehicle\'s layout', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { layout: 'sedan_4' });
    const trip = await createTrip(driver, vehicle);
    const err = await pgError(
      sql(
        `insert into public.trip_seats (trip_id, seat_no, seat_code, seat_class, row_no, col_no, price_paise)
         values ($1, 5, '3A', 'third_row', 3, 1, 65000)`,
        [trip],
      ),
    );
    expect(err.code).toBe(ERR.checkViolation);
    expect(err.message).toMatch(/not part of this vehicle's layout/);
  });

  it('refuses a seat layout with a seventh seat', async () => {
    const [layout] = await sql<{ id: string }>(
      `insert into public.seat_layouts (code, name, passenger_seat_count) values ('test_6', 'Test six', 6) returning id`,
    );
    try {
      const err = await pgError(
        sql(
          `insert into public.seat_layout_seats (layout_id, seat_no, seat_code, seat_class, row_no, col_no)
           values ($1, 7, '3B', 'third_row', 3, 2)`,
          [layout!.id],
        ),
      );
      expect(err.code).toBe(ERR.checkViolation);
    } finally {
      await sql('delete from public.seat_layouts where id = $1', [layout!.id]);
    }
  });
});

describe('one registration number, one vehicle', () => {
  function addAs(driverId: string, registration: string, commit = false) {
    return as(
      user(driverId),
      (c) =>
        c.query(
          `insert into public.vehicles (driver_id, registration_number, make, model, layout_id)
           select $1, $2, 'Toyota', 'Innova Crysta', id from public.seat_layouts where code = 'suv_6_bench'`,
          [driverId, registration],
        ),
      { commit },
    );
  }

  it('refuses a second driver adding a registration another account already has', async () => {
    const first = await createApprovedDriver('First Owner');
    const second = await createApprovedDriver('Second Driver');
    const registration = `UK07TB${randomInt(1000, 9999)}${randomInt(0, 9)}`;
    await addAs(first, registration, true);

    const err = await pgError(addAs(second, registration));
    expect(err.code).toBe(ERR.uniqueViolation);
    expect(err.constraint).toBe('vehicles_registration_number_key');
    // Nor can the same driver add it a second time.
    expect((await pgError(addAs(first, registration))).code).toBe(ERR.uniqueViolation);
  });

  it('stores registrations in one form, so spacing or case cannot make a second record', async () => {
    const driver = await createApprovedDriver();
    expect((await pgError(addAs(driver, 'uk07tb1234'))).code).toBe(ERR.checkViolation);
    expect((await pgError(addAs(driver, 'UK 07 TB 1234'))).code).toBe(ERR.checkViolation);
  });
});

describe('rule 2: larger vehicles are booked whole, never by seat', () => {
  it('refuses a seat-by-seat trip on a tempo traveller', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { layout: 'tempo_12' });
    const err = await pgError(createTrip(driver, vehicle, { bookingMode: 'seat' }));
    expect(err.code).toBe(ERR.checkViolation);
    expect(err.message).toMatch(/can only be booked as a whole vehicle/);
  });

  it('allows a whole-vehicle trip on a tempo traveller, with no individual seats', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { layout: 'tempo_12' });
    const trip = await createTrip(driver, vehicle, {
      bookingMode: 'whole_vehicle',
      wholeVehiclePricePaise: 1_200_000,
    });
    expect(await tripSeats(trip)).toEqual([]);
  });

  it('refuses individual seats on a whole-vehicle trip', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { layout: 'tempo_12' });
    const trip = await createTrip(driver, vehicle, {
      bookingMode: 'whole_vehicle',
      wholeVehiclePricePaise: 1_200_000,
    });
    const err = await pgError(
      sql(
        `insert into public.trip_seats (trip_id, seat_no, seat_code, seat_class, row_no, col_no, price_paise)
         values ($1, 1, '1A', 'front', 1, 1, 100000)`,
        [trip],
      ),
    );
    expect(err.message).toMatch(/whole-vehicle trip has no individually bookable seats/);
  });

  it('refuses a layout of more than 6 seats that lists individual seats', async () => {
    const [layout] = await sql<{ id: string }>('select id from public.seat_layouts where code = $1', ['tempo_12']);
    const err = await pgError(
      sql(
        `insert into public.seat_layout_seats (layout_id, seat_no, seat_code, seat_class, row_no, col_no)
         values ($1, 1, '1A', 'front', 1, 1)`,
        [layout!.id],
      ),
    );
    expect(err.message).toMatch(/whole-vehicle only/);
  });
});

describe('rule 3: pickups and drops only at admin-defined hubs', () => {
  it('refuses a stop at a hub that is not on the route', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle, { publish: false });
    const [city] = await sql<{ id: string }>(`select id from public.cities where slug = 'delhi'`);
    const [hub] = await sql<{ id: string }>(
      `insert into public.hubs (slug, city_id, name, lat, lng) values ('test-roadside', $1, 'Roadside', 28.6, 77.2) returning id`,
      [city!.id],
    );
    const err = await pgError(
      sql(
        `insert into public.trip_stops (trip_id, route_id, hub_id, kind, seq, scheduled_at)
         select $1, route_id, $2, 'drop', 9, departure_at + interval '7 hours' from public.trips where id = $1`,
        [trip, hub!.id],
      ),
    );
    expect(err.code).toBe(ERR.foreignKeyViolation);
    expect(err.constraint).toBe('trip_stops_route_hub_fkey');
    await sql('delete from public.hubs where id = $1', [hub!.id]);
  });

  it('refuses a pickup at a hub the route only allows as a drop', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle, { publish: false });
    await sql(
      `delete from public.trip_stops where trip_id = $1
       and hub_id = (select id from public.hubs where slug = 'kashmere-gate-isbt')`,
      [trip],
    );
    const err = await pgError(
      sql(
        `insert into public.trip_stops (trip_id, route_id, hub_id, kind, seq, scheduled_at)
         select $1, t.route_id, h.id, 'pickup', 9, t.departure_at
         from public.trips t, public.hubs h where t.id = $1 and h.slug = 'kashmere-gate-isbt'`,
        [trip],
      ),
    );
    expect(err.constraint).toBe('trip_stops_route_hub_fkey');
  });

  it('cannot publish a trip without at least one pickup and one drop hub', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const route = await routeId();
    const [trip] = await sql<{ id: string }>(
      `insert into public.trips (driver_id, vehicle_id, route_id, departure_at, base_seat_price_paise)
       values ($1, $2, $3, $4, 65000) returning id`,
      [driver, vehicle, route, hoursFromNow(72)],
    );
    const err = await pgError(sql(`update public.trips set status = 'scheduled' where id = $1`, [trip!.id]));
    expect(err.message).toMatch(/at least one pickup hub and one drop hub/);
  });

  it('refuses a booking whose pickup is a drop hub', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle);
    const passenger = await createUser();
    const [seat] = await tripSeats(trip);
    const err = await pgError(
      insertBooking({
        passengerId: passenger,
        tripId: trip,
        pickupHub: 'anand-vihar-isbt',
        dropHub: 'kashmere-gate-isbt',
        seats: [{ tripSeatId: seat!.id, name: 'Asha Rawat', price: splitPrice(65_000, rates) }],
      }),
    );
    expect(err.message).toMatch(/pickup point must be one of the trip's pickup hubs/);
  });
});

describe('rule 4: bookings close before departure', () => {
  it('sets the close time from the platform cutoff (60 minutes)', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const departure = hoursFromNow(72);
    const trip = await createTrip(driver, vehicle, { departureAt: departure });
    const [row] = await sql<{ minutes: number }>(
      `select extract(epoch from departure_at - booking_closes_at)::int / 60 as minutes from public.trips where id = $1`,
      [trip],
    );
    expect(row!.minutes).toBe(60);
  });

  it('ignores a close time written by the caller', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const route = await routeId();
    const departure = hoursFromNow(72);
    const [trip] = await sql<{ booking_closes_at: Date }>(
      `insert into public.trips (driver_id, vehicle_id, route_id, departure_at, base_seat_price_paise, booking_closes_at)
       values ($1, $2, $3, $4, 65000, $4) returning booking_closes_at`,
      [driver, vehicle, route, departure],
    );
    expect(departure.getTime() - trip!.booking_closes_at.getTime()).toBe(60 * 60_000);
  });

  it('cannot publish a trip whose bookings would already be closed', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const err = await pgError(createTrip(driver, vehicle, { departureAt: hoursFromNow(0.5) }));
    expect(err.message).toMatch(/would already be closed/);
  });
});

describe('rule 5: one seat, one active booking', () => {
  it('refuses a second active booking for the same seat', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle);
    const [seat] = await tripSeats(trip);
    const price = splitPrice(seat!.price_paise, rates);

    await insertBooking({
      passengerId: await createUser(),
      tripId: trip,
      pickupHub: 'haldwani-bus-stand',
      dropHub: 'anand-vihar-isbt',
      seats: [{ tripSeatId: seat!.id, name: 'Asha Rawat', price }],
    });

    const err = await pgError(
      insertBooking({
        passengerId: await createUser(),
        tripId: trip,
        pickupHub: 'haldwani-bus-stand',
        dropHub: 'anand-vihar-isbt',
        seats: [{ tripSeatId: seat!.id, name: 'Vikram Bisht', price }],
      }),
    );
    expect(err.code).toBe(ERR.uniqueViolation);
    expect(err.constraint).toBe('booking_seats_one_active_per_seat');
  });

  it('lets a seat be booked again once the earlier booking released it', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle);
    const [seat] = await tripSeats(trip);
    const price = splitPrice(seat!.price_paise, rates);
    const { bookingId } = await insertBooking({
      passengerId: await createUser(),
      tripId: trip,
      pickupHub: 'haldwani-bus-stand',
      dropHub: 'anand-vihar-isbt',
      seats: [{ tripSeatId: seat!.id, name: 'Asha Rawat', price }],
    });

    await sql(
      `update public.booking_seats set status = 'released'
       where booking_leg_id in (select id from public.booking_legs where booking_id = $1)`,
      [bookingId],
    );
    await sql(`update public.trip_seats set status = 'available', booking_id = null where id = $1`, [seat!.id]);

    await insertBooking({
      passengerId: await createUser(),
      tripId: trip,
      pickupHub: 'haldwani-bus-stand',
      dropHub: 'anand-vihar-isbt',
      seats: [{ tripSeatId: seat!.id, name: 'Vikram Bisht', price }],
    });
  });

  it('refuses a seat from a different trip than the booking leg', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const tripA = await createTrip(driver, vehicle);
    const tripB = await createTrip(driver, vehicle, { departureAt: hoursFromNow(96) });
    const [seatOnB] = await tripSeats(tripB);
    const err = await pgError(
      insertBooking({
        passengerId: await createUser(),
        tripId: tripA,
        pickupHub: 'haldwani-bus-stand',
        dropHub: 'anand-vihar-isbt',
        seats: [{ tripSeatId: seatOnB!.id, name: 'Asha Rawat', price: splitPrice(65_000, rates) }],
      }),
    );
    expect(err.code).toBe(ERR.foreignKeyViolation);
    expect(err.constraint).toBe('booking_seats_seat_fkey');
  });
});

describe('rule 6: seat-level pricing', () => {
  it('keeps per-seat adjustments when the base price changes', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle, { basePricePaise: 65_000 });
    await sql(`update public.trip_seats set price_paise = 70000 where trip_id = $1 and seat_class = 'front'`, [trip]);
    await sql(`update public.trip_seats set price_paise = 55000 where trip_id = $1 and seat_class = 'third_row'`, [trip]);

    await sql('update public.trips set base_seat_price_paise = 60000 where id = $1', [trip]);

    const prices = Object.fromEntries((await tripSeats(trip)).map((s) => [s.seat_code, s.price_paise]));
    expect(prices).toEqual({ '1A': 65_000, '2A': 60_000, '2B': 60_000, '2C': 60_000, '3A': 50_000, '3C': 50_000 });
  });

  it('refuses a seat price of zero', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle);
    const err = await pgError(sql('update public.trip_seats set price_paise = 0 where trip_id = $1', [trip]));
    expect(err.code).toBe(ERR.checkViolation);
  });
});

describe('rule 7: return deals always carry their comparison', () => {
  async function setReference(paise: number | null) {
    await sql('update public.routes set reference_seat_fare_paise = $1 where id = $2', [paise, await routeId()]);
  }

  it('cannot be a return deal while the route has no reference fare', async () => {
    await setReference(null);
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const err = await pgError(createTrip(driver, vehicle, { isReturnDeal: true, basePricePaise: 65_000 }));
    expect(err.message).toMatch(/no reference fare yet/);
  });

  it('copies the route\'s reference fare as the comparison, whatever the driver sends', async () => {
    await setReference(97_000);
    try {
      const driver = await createApprovedDriver();
      const vehicle = await createVehicle(driver);
      const route = await routeId();
      const [row] = await sql<{ compare_at_fare_paise: number }>(
        `insert into public.trips
           (driver_id, vehicle_id, route_id, departure_at, base_seat_price_paise, is_return_deal, compare_at_fare_paise)
         values ($1, $2, $3, $4, 65000, true, 500000)
         returning compare_at_fare_paise`,
        [driver, vehicle, route, hoursFromNow(72)],
      );
      expect(row!.compare_at_fare_paise).toBe(97_000);
    } finally {
      await setReference(null);
    }
  });

  it('refuses a deal priced at or above the reference fare', async () => {
    await setReference(65_000);
    try {
      const driver = await createApprovedDriver();
      const vehicle = await createVehicle(driver);
      const err = await pgError(createTrip(driver, vehicle, { isReturnDeal: true, basePricePaise: 65_000 }));
      expect(err.message).toMatch(/must be cheaper than the route's reference fare/);
    } finally {
      await setReference(null);
    }
  });

  it('stores no comparison on a trip that is not a deal', async () => {
    await setReference(97_000);
    try {
      const driver = await createApprovedDriver();
      const vehicle = await createVehicle(driver);
      const trip = await createTrip(driver, vehicle);
      const [row] = await sql<{ compare_at_fare_paise: number | null }>(
        'select compare_at_fare_paise from public.trips where id = $1',
        [trip],
      );
      expect(row!.compare_at_fare_paise).toBeNull();
    } finally {
      await setReference(null);
    }
  });
});

describe('rules 9 and 10: commission and the money fields', () => {
  it('refuses a commission above 20% in the settings', async () => {
    const err = await pgError(sql('update public.platform_settings set commission_bps = 2001'));
    expect(err.constraint).toBe('platform_settings_commission_max_20pct');
  });

  it('accepts exactly 20% and records the change in the history', async () => {
    const [before] = await sql<{ n: number }>('select count(*) as n from public.settings_history');
    await sql('update public.platform_settings set commission_bps = 2000');
    await sql('update public.platform_settings set commission_bps = 1200');
    const [after] = await sql<{ n: number }>('select count(*) as n from public.settings_history');
    expect(after!.n - before!.n).toBe(2);
  });

  it('refuses a booking recorded with more than 20% commission', async () => {
    const passenger = await createUser();
    const err = await pgError(
      sql(
        `insert into public.bookings
           (passenger_id, total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise,
            gst_rate_bps, commission_bps, hold_expires_at)
         values ($1, 65000, 61905, 3095, 15476, 46429, 500, 2500, now())`,
        [passenger],
      ),
    );
    expect(err.constraint).toBe('bookings_commission_max_20pct');
  });

  it('refuses a booking whose fare and GST do not add up to the total', async () => {
    const passenger = await createUser();
    const err = await pgError(
      sql(
        `insert into public.bookings
           (passenger_id, total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise,
            gst_rate_bps, commission_bps, hold_expires_at)
         values ($1, 65000, 61905, 3000, 7429, 54476, 500, 1200, now())`,
        [passenger],
      ),
    );
    expect(err.constraint).toBe('bookings_total_is_fare_plus_gst');
  });

  it('stores fare, GST and commission separately on the booking, the leg and each seat', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle);
    const seats = (await tripSeats(trip)).slice(0, 3);
    const { bookingId } = await insertBooking({
      passengerId: await createUser(),
      tripId: trip,
      pickupHub: 'haldwani-bus-stand',
      dropHub: 'anand-vihar-isbt',
      seats: seats.map((s, i) => ({ tripSeatId: s.id, name: `Passenger ${i + 1}`, price: splitPrice(s.price_paise, rates) })),
    });
    const [row] = await sql<{ total_paise: number; fare_paise: number; gst_paise: number; commission_paise: number }>(
      'select total_paise, fare_paise, gst_paise, commission_paise from public.bookings where id = $1',
      [bookingId],
    );
    expect(row).toEqual({ total_paise: 195_000, fare_paise: 185_715, gst_paise: 9_285, commission_paise: 22_287 });
  });
});

describe('safety: KYC gate', () => {
  it('a driver without approval cannot create a trip', async () => {
    const driver = await createDraftDriver();
    const vehicle = await createVehicle(driver, { approve: false });
    const err = await pgError(createTrip(driver, vehicle));
    expect(err.message).toMatch(/Driver KYC is not approved/);
  });

  it('an approved driver cannot list a trip with an unapproved vehicle', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { approve: false });
    const err = await pgError(createTrip(driver, vehicle));
    expect(err.message).toMatch(/Vehicle is not approved/);
  });

  it('a driver cannot be approved until licence, police verification and photo are approved', async () => {
    const driver = await createDraftDriver();
    await addApprovedDoc(driver, 'driving_licence');
    const err = await pgError(sql(`update public.drivers set kyc_status = 'approved' where user_id = $1`, [driver]));
    expect(err.message).toMatch(/police_verification,photo/);
  });

  it('a vehicle cannot be approved until RC, permit and insurance are approved', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { approve: false });
    await addApprovedDoc(driver, 'vehicle_rc', vehicle);
    const err = await pgError(sql(`update public.vehicles set status = 'approved' where id = $1`, [vehicle]));
    expect(err.message).toMatch(/permit,insurance/);
  });

  it('a trip cannot be listed for a date after the insurance expires', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver, { approve: false });
    await addApprovedDoc(driver, 'vehicle_rc', vehicle);
    await addApprovedDoc(driver, 'permit', vehicle);
    const expires = hoursFromNow(48).toISOString().slice(0, 10);
    await addApprovedDoc(driver, 'insurance', vehicle, expires);
    await sql(`update public.vehicles set status = 'approved' where id = $1`, [vehicle]);

    const err = await pgError(createTrip(driver, vehicle, { departureAt: hoursFromNow(24 * 7) }));
    expect(err.message).toMatch(/expired on the travel date: \{insurance\}/);
  });

  it('a suspended driver can no longer publish', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const trip = await createTrip(driver, vehicle, { publish: false });
    await sql(`update public.drivers set kyc_status = 'suspended' where user_id = $1`, [driver]);
    const err = await pgError(sql(`update public.trips set status = 'scheduled' where id = $1`, [trip]));
    expect(err.message).toMatch(/Driver KYC is not approved \(status: suspended\)/);
  });

  it('starting KYC makes the user a driver', async () => {
    const driver = await createDraftDriver();
    const roles = await sql<{ role: string }>('select role from public.user_roles where user_id = $1 order by role', [driver]);
    expect(roles.map((r) => r.role)).toEqual(['passenger', 'driver']);
  });
});

describe('append-only records', () => {
  it('refuses edits and deletes on the ledger', async () => {
    const driver = await createApprovedDriver();
    const [entry] = await sql<{ id: number }>(
      `insert into public.ledger_entries (driver_id, entry_type, amount_paise) values ($1, 'trip_fare', 61905) returning id`,
      [driver],
    );
    expect((await pgError(sql('update public.ledger_entries set amount_paise = 1 where id = $1', [entry!.id]))).code).toBe(
      ERR.restrictViolation,
    );
    expect((await pgError(sql('delete from public.ledger_entries where id = $1', [entry!.id]))).code).toBe(
      ERR.restrictViolation,
    );
  });

  it('refuses a ledger entry with the wrong sign', async () => {
    const driver = await createApprovedDriver();
    const err = await pgError(
      sql(`insert into public.ledger_entries (driver_id, entry_type, amount_paise) values ($1, 'commission', 7429)`, [driver]),
    );
    expect(err.constraint).toBe('ledger_entries_sign_matches_type');
  });

  it('refuses a payout marked paid without a bank reference', async () => {
    const driver = await createApprovedDriver();
    const err = await pgError(
      sql(
        `insert into public.payouts (driver_id, period_start, period_end, amount_paise, status, paid_at)
         values ($1, '2026-11-09', '2026-11-15', 54476, 'paid', now())`,
        [driver],
      ),
    );
    expect(err.constraint).toBe('payouts_paid_has_reference');
  });
});

describe('complaints', () => {
  it('get a response deadline 48 hours after they are raised', async () => {
    const passenger = await createUser();
    const [row] = await sql<{ hours: number }>(
      `insert into public.complaints (raised_by, category, description)
       values ($1, 'delay_or_no_show', 'Driver arrived forty minutes late at the bus stand.')
       returning extract(epoch from respond_by - created_at)::int / 3600 as hours`,
      [passenger],
    );
    expect(row!.hours).toBe(48);
  });
});

describe('draft trips need their stops added after creation', () => {
  it('can be built in two steps and then published', async () => {
    const driver = await createApprovedDriver();
    const vehicle = await createVehicle(driver);
    const route = await routeId();
    const [trip] = await sql<{ id: string }>(
      `insert into public.trips (driver_id, vehicle_id, route_id, departure_at, base_seat_price_paise)
       values ($1, $2, $3, $4, 65000) returning id`,
      [driver, vehicle, route, hoursFromNow(72)],
    );
    await addAllStops(trip!.id);
    await sql(`update public.trips set status = 'scheduled' where id = $1`, [trip!.id]);
    const [row] = await sql<{ status: string }>('select status from public.trips where id = $1', [trip!.id]);
    expect(row!.status).toBe('scheduled');
  });
});
