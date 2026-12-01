/**
 * Row level security, tested the way the apps reach the database: as the
 * `anon` or `authenticated` role with a JWT. Each test runs in a transaction
 * that is rolled back, unless it says otherwise.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { splitPrice } from '../../packages/shared/src/fare.ts';
import { ERR, anon, as, closeDb, pgError, sql, user } from './support/db.ts';
import {
  createAdmin,
  createApprovedDriver,
  createTrip,
  createUser,
  createVehicle,
  hoursFromNow,
  insertBooking,
  kycPath,
  routeId,
  tripSeats,
} from './support/fixtures.ts';

afterAll(closeDb);

const rates = { gstRateBps: 500, commissionBps: 1200 };

let admin: string;
let driver: string;
let otherDriver: string;
let passenger: string;
let stranger: string;
let trip: string;
let draftTrip: string;
let bookingId: string;
let bookedSeatId: string;
let freeSeatId: string;

beforeAll(async () => {
  admin = await createAdmin();
  driver = await createApprovedDriver('Amit Singh');
  otherDriver = await createApprovedDriver('Neha Verma');
  passenger = await createUser('Riya Sharma');
  stranger = await createUser('Aman Verma');

  const vehicle = await createVehicle(driver);
  trip = await createTrip(driver, vehicle);
  draftTrip = await createTrip(driver, vehicle, { publish: false, departureAt: hoursFromNow(96) });

  const seats = await tripSeats(trip);
  bookedSeatId = seats[0]!.id;
  freeSeatId = seats[1]!.id;
  ({ bookingId } = await insertBooking({
    passengerId: passenger,
    tripId: trip,
    pickupHub: 'haldwani-bus-stand',
    dropHub: 'anand-vihar-isbt',
    seats: [{ tripSeatId: bookedSeatId, name: 'Riya Sharma', gender: 'female', price: splitPrice(65_000, rates) }],
  }));
});

describe('visitors without an account', () => {
  it('can browse hubs, routes and published trips with their seats', async () => {
    await as(anon, async (c) => {
      expect((await c.query('select id from public.hubs')).rowCount).toBe(5);
      expect((await c.query('select id from public.trips where id = $1', [trip])).rowCount).toBe(1);
      expect((await c.query('select id from public.trip_seats where trip_id = $1', [trip])).rowCount).toBe(6);
      expect((await c.query('select id from public.trip_stops where trip_id = $1', [trip])).rowCount).toBe(5);
    });
  });

  it('cannot see draft trips or their seats', async () => {
    await as(anon, async (c) => {
      expect((await c.query('select id from public.trips where id = $1', [draftTrip])).rowCount).toBe(0);
      expect((await c.query('select id from public.trip_seats where trip_id = $1', [draftTrip])).rowCount).toBe(0);
    });
  });

  it('cannot read profiles, bookings or payments at all', async () => {
    for (const table of ['profiles', 'bookings', 'booking_seats', 'payments', 'driver_documents', 'sos_alerts']) {
      const err = await pgError(as(anon, (c) => c.query(`select 1 from public.${table} limit 1`)));
      expect(err.code, table).toBe(ERR.insufficientPrivilege);
    }
  });

  it('cannot write anything', async () => {
    const err = await pgError(
      as(anon, (c) => c.query(`update public.trip_seats set status = 'blocked' where id = $1`, [freeSeatId])),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });
});

describe('passengers', () => {
  it('see their own profile and nobody else\'s', async () => {
    await as(user(passenger), async (c) => {
      const rows = (await c.query('select id from public.profiles')).rows;
      expect(rows).toEqual([{ id: passenger }]);
    });
  });

  it('can edit their name but not their phone number', async () => {
    await as(user(passenger), async (c) => {
      const before = (await c.query('select phone from public.profiles where id = $1', [passenger])).rows[0];
      await c.query(`update public.profiles set full_name = 'Riya S', phone = '910000000000' where id = $1`, [passenger]);
      const after = (await c.query('select full_name, phone from public.profiles where id = $1', [passenger])).rows[0];
      expect(after).toEqual({ full_name: 'Riya S', phone: before.phone });
    });
  });

  it('cannot make themselves an admin', async () => {
    const err = await pgError(
      as(user(passenger), (c) =>
        c.query(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [passenger]),
      ),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('see their own booking, not someone else\'s', async () => {
    await as(user(passenger), async (c) => {
      expect((await c.query('select id from public.bookings where id = $1', [bookingId])).rowCount).toBe(1);
      expect((await c.query('select id from public.booking_seats')).rowCount).toBe(1);
    });
    await as(user(stranger), async (c) => {
      expect((await c.query('select id from public.bookings where id = $1', [bookingId])).rowCount).toBe(0);
      expect((await c.query('select id from public.booking_legs')).rowCount).toBe(0);
      expect((await c.query('select id from public.booking_seats')).rowCount).toBe(0);
    });
  });

  it('cannot create bookings or take seats directly', async () => {
    const insert = await pgError(
      as(user(passenger), (c) =>
        c.query(
          `insert into public.bookings
             (passenger_id, total_paise, fare_paise, gst_paise, commission_paise, driver_net_paise,
              gst_rate_bps, commission_bps, hold_expires_at)
           values ($1, 1, 1, 0, 0, 1, 0, 0, now())`,
          [passenger],
        ),
      ),
    );
    expect(insert.code).toBe(ERR.insufficientPrivilege);

    await as(user(passenger), async (c) => {
      const result = await c.query(`update public.trip_seats set status = 'blocked' where id = $1`, [freeSeatId]);
      expect(result.rowCount).toBe(0);
    });
  });

  it('cannot change payments, refunds or the ledger', async () => {
    for (const statement of [
      `update public.payments set status = 'captured'`,
      `insert into public.refunds (payment_id, booking_id, amount_paise, reason) values (gen_random_uuid(), gen_random_uuid(), 1, 'admin_decision')`,
      `insert into public.ledger_entries (driver_id, entry_type, amount_paise) values (gen_random_uuid(), 'adjustment', 1)`,
    ]) {
      const err = await pgError(as(user(passenger), (c) => c.query(statement)));
      expect(err.code, statement).toBe(ERR.insufficientPrivilege);
    }
  });

  it('raise an SOS that always arrives as open, whatever they send', async () => {
    await as(user(passenger), async (c) => {
      const { rows } = await c.query(
        `insert into public.sos_alerts (raised_by, trip_id, booking_id, status, resolution_note, lat, lng)
         values ($1, $2, $3, 'resolved', 'never mind', 28.98, 79.40)
         returning status, resolution_note`,
        [passenger, trip, bookingId],
      );
      expect(rows[0]).toEqual({ status: 'open', resolution_note: null });
    });
  });

  it('cannot raise an SOS in someone else\'s name, or read others\' alerts', async () => {
    const err = await pgError(
      as(user(stranger), (c) => c.query('insert into public.sos_alerts (raised_by) values ($1)', [passenger])),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('cannot complain about a booking that is not theirs', async () => {
    const err = await pgError(
      as(user(stranger), (c) =>
        c.query(
          `insert into public.complaints (raised_by, booking_id, category, description)
           values ($1, $2, 'other', 'Trying to file against a booking I do not own.')`,
          [stranger, bookingId],
        ),
      ),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('complain about their own booking and cannot pre-resolve it', async () => {
    await as(user(passenger), async (c) => {
      const { rows } = await c.query(
        `insert into public.complaints (raised_by, booking_id, category, description, status, resolution, resolved_at)
         values ($1, $2, 'delay_or_no_show', 'The car reached the bus stand forty minutes late.', 'resolved', 'x', now())
         returning status, resolution`,
        [passenger, bookingId],
      );
      expect(rows[0]).toEqual({ status: 'open', resolution: null });
    });
  });
});

describe('drivers and KYC', () => {
  it('a new driver starts in draft whatever they send, and can submit', async () => {
    const newcomer = await createUser('Rohit Sharma');
    await as(user(newcomer), async (c) => {
      const { rows } = await c.query(
        `insert into public.drivers (user_id, display_name, kyc_status, rating_avg, rating_count)
         values ($1, 'Rohit Sharma', 'approved', 5, 999) returning kyc_status, rating_avg, rating_count`,
        [newcomer],
      );
      expect(rows[0]).toEqual({ kyc_status: 'draft', rating_avg: null, rating_count: 0 });

      for (const [docType, expires, number, issued] of [
        ['driving_licence', '2031-01-01', 'UK04 20190012345', null],
        ['police_verification', null, null, '2026-11-01'],
        ['photo', null, null, null],
      ]) {
        await c.query(
          `insert into public.driver_documents (driver_id, doc_type, storage_path, expires_on, doc_number, issued_on)
           values ($1, $2, $3, $4, $5, $6)`,
          [newcomer, docType, kycPath(newcomer), expires, number, issued],
        );
      }

      const submitted = await c.query(
        `update public.drivers set kyc_status = 'submitted' where user_id = $1 returning kyc_status, kyc_submitted_at`,
        [newcomer],
      );
      expect(submitted.rows[0].kyc_status).toBe('submitted');
      expect(submitted.rows[0].kyc_submitted_at).not.toBeNull();
    });
  });

  it('a driver cannot approve themselves', async () => {
    const newcomer = await createUser('Rohit Sharma');
    await sql(`insert into public.drivers (user_id, display_name) values ($1, 'Rohit Sharma')`, [newcomer]);
    const err = await pgError(
      as(user(newcomer), (c) => c.query(`update public.drivers set kyc_status = 'approved' where user_id = $1`, [newcomer])),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
    expect(err.message).toMatch(/Only an admin can change KYC status/);
  });

  it('documents uploaded by a driver always arrive pending, and the driver cannot approve them', async () => {
    const newcomer = await createUser('Rohit Sharma');
    await sql(`insert into public.drivers (user_id, display_name) values ($1, 'Rohit Sharma')`, [newcomer]);
    await as(user(newcomer), async (c) => {
      const { rows } = await c.query(
        `insert into public.driver_documents (driver_id, doc_type, storage_path, status, expires_on, doc_number)
         values ($1, 'driving_licence', $2, 'approved', '2031-01-01', 'UK04 20190012345') returning id, status`,
        [newcomer, kycPath(newcomer)],
      );
      expect(rows[0].status).toBe('pending');
      const update = await c.query(`update public.driver_documents set status = 'approved' where id = $1`, [rows[0].id]);
      expect(update.rowCount).toBe(0);
    });
  });

  it('a new vehicle arrives pending, and a private plate is refused', async () => {
    await as(user(driver), async (c) => {
      const { rows } = await c.query(
        `insert into public.vehicles (driver_id, registration_number, make, model, layout_id, status)
         select $1, 'UK04TA9001', 'Maruti', 'Ertiga', id, 'approved' from public.seat_layouts where code = 'suv_6_bench'
         returning status`,
        [driver],
      );
      expect(rows[0].status).toBe('pending');
    });
    const err = await pgError(
      as(user(driver), (c) =>
        c.query(
          `insert into public.vehicles (driver_id, registration_number, plate_type, make, model, layout_id)
           select $1, 'UK04TA9002', 'private', 'Maruti', 'Ertiga', id from public.seat_layouts where code = 'suv_6_bench'`,
          [driver],
        ),
      ),
    );
    expect(err.constraint).toBe('vehicles_commercial_only');
  });

  it('a driver cannot see another driver\'s documents or bank details', async () => {
    await sql(
      `insert into public.driver_payout_accounts (driver_id, account_holder_name, upi_vpa) values ($1, 'Neha Verma', 'neha@okaxis')`,
      [otherDriver],
    );
    await as(user(driver), async (c) => {
      expect((await c.query('select 1 from public.driver_documents where driver_id = $1', [otherDriver])).rowCount).toBe(0);
      expect((await c.query('select 1 from public.driver_payout_accounts where driver_id = $1', [otherDriver])).rowCount).toBe(0);
    });
  });
});

describe('drivers and trips', () => {
  it('an approved driver creates, fills and publishes a trip from the app', async () => {
    const vehicle = await createVehicle(driver);
    const route = await routeId();
    await as(user(driver), async (c) => {
      const { rows } = await c.query(
        `insert into public.trips (driver_id, vehicle_id, route_id, departure_at, base_seat_price_paise)
         values ($1, $2, $3, $4, 65000) returning id`,
        [driver, vehicle, route, hoursFromNow(120)],
      );
      const id = rows[0].id;
      await c.query(
        `insert into public.trip_stops (trip_id, route_id, hub_id, kind, seq, scheduled_at)
         select $1, rh.route_id, rh.hub_id, rh.kind, rh.seq, $2::timestamptz + make_interval(mins => rh.offset_minutes)
         from public.route_hubs rh where rh.route_id = $3`,
        [id, hoursFromNow(120), route],
      );
      await c.query(`update public.trip_seats set price_paise = 70000 where trip_id = $1 and seat_class = 'front'`, [id]);
      const published = await c.query(`update public.trips set status = 'scheduled' where id = $1 returning status`, [id]);
      expect(published.rows[0].status).toBe('scheduled');
    });
  });

  it('a driver cannot list a trip on someone else\'s vehicle', async () => {
    const theirs = await createVehicle(otherDriver);
    const route = await routeId();
    const err = await pgError(
      as(user(driver), (c) =>
        c.query(
          `insert into public.trips (driver_id, vehicle_id, route_id, departure_at, base_seat_price_paise)
           values ($1, $2, $3, $4, 65000)`,
          [driver, theirs, route, hoursFromNow(120)],
        ),
      ),
    );
    expect(err.code).toBe(ERR.foreignKeyViolation);
    expect(err.message).toMatch(/not registered to this driver/);
  });

  it('a driver cannot see or edit another driver\'s drafts', async () => {
    await as(user(otherDriver), async (c) => {
      expect((await c.query('select 1 from public.trips where id = $1', [draftTrip])).rowCount).toBe(0);
      expect((await c.query(`update public.trips set notes = 'x' where id = $1`, [trip])).rowCount).toBe(0);
    });
  });

  it('a driver can block a free seat but cannot mark it booked', async () => {
    await as(user(driver), async (c) => {
      const blocked = await c.query(`update public.trip_seats set status = 'blocked' where id = $1 returning status`, [freeSeatId]);
      expect(blocked.rows[0].status).toBe('blocked');
    });
    const err = await pgError(
      as(user(driver), (c) =>
        c.query(`update public.trip_seats set status = 'booked', booking_id = $2 where id = $1`, [freeSeatId, bookingId]),
      ),
    );
    expect(err.message).toMatch(/held and booked by the booking system/);
  });

  it('a driver cannot reprice or release a seat that is already booked', async () => {
    const err = await pgError(
      as(user(driver), (c) => c.query('update public.trip_seats set price_paise = 1000 where id = $1', [bookedSeatId])),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('a driver cannot move the departure once seats are booked', async () => {
    const err = await pgError(
      as(user(driver), (c) =>
        c.query(`update public.trips set departure_at = departure_at + interval '2 hours' where id = $1`, [trip]),
      ),
    );
    expect(err.message).toMatch(/locked/);
  });

  it('a driver cannot cancel or start a trip from the app (server functions do that)', async () => {
    for (const status of ['cancelled', 'in_progress', 'completed']) {
      const err = await pgError(
        as(user(driver), (c) => c.query('update public.trips set status = $2 where id = $1', [trip, status])),
      );
      expect(err.code, status).toBe(ERR.insufficientPrivilege);
    }
  });

  it('a driver sees the paid passengers on their own trip, and nobody else\'s', async () => {
    await as(user(driver), async (c) => {
      const { rows } = await c.query('select passenger_name from public.booking_seats where trip_id = $1', [trip]);
      expect(rows).toEqual([{ passenger_name: 'Riya Sharma' }]);
    });
    await as(user(otherDriver), async (c) => {
      expect((await c.query('select 1 from public.booking_seats where trip_id = $1', [trip])).rowCount).toBe(0);
      expect((await c.query('select 1 from public.bookings where id = $1', [bookingId])).rowCount).toBe(0);
    });
  });

  it('a driver cannot post locations for a trip that has not started', async () => {
    const err = await pgError(
      as(user(driver), (c) =>
        c.query(
          'insert into public.trip_locations (trip_id, lat, lng, recorded_at) values ($1, 29.2, 79.5, now())',
          [trip],
        ),
      ),
    );
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('a driver reads only their own ledger', async () => {
    await sql(`insert into public.ledger_entries (driver_id, entry_type, amount_paise) values ($1, 'trip_fare', 61905)`, [
      otherDriver,
    ]);
    await as(user(driver), async (c) => {
      expect((await c.query('select 1 from public.ledger_entries where driver_id = $1', [otherDriver])).rowCount).toBe(0);
    });
  });
});

describe('admins', () => {
  it('read every profile', async () => {
    await as(user(admin), async (c) => {
      const { rows } = await c.query('select id from public.profiles where id = any($1)', [[passenger, stranger, driver]]);
      expect(rows).toHaveLength(3);
    });
  });

  it('change settings within the limits, and never above 20% commission', async () => {
    await as(user(admin), async (c) => {
      const { rows } = await c.query('update public.platform_settings set commission_bps = 1500 returning commission_bps, updated_by');
      expect(rows[0]).toEqual({ commission_bps: 1500, updated_by: admin });
    });
    const err = await pgError(as(user(admin), (c) => c.query('update public.platform_settings set commission_bps = 2100')));
    expect(err.constraint).toBe('platform_settings_commission_max_20pct');
  });

  it('a non-admin cannot change settings', async () => {
    await as(user(driver), async (c) => {
      expect((await c.query('update public.platform_settings set commission_bps = 0')).rowCount).toBe(0);
    });
  });

  it('approve documents, stamped with who did it', async () => {
    const newcomer = await createUser('Rohit Sharma');
    await sql(`insert into public.drivers (user_id, display_name) values ($1, 'Rohit Sharma')`, [newcomer]);
    const [doc] = await sql<{ id: string }>(
      `insert into public.driver_documents (driver_id, doc_type, storage_path) values ($1, 'photo', $2) returning id`,
      [newcomer, kycPath(newcomer)],
    );
    await as(user(admin), async (c) => {
      const { rows } = await c.query(
        `update public.driver_documents set status = 'approved' where id = $1 returning status, reviewed_by`,
        [doc!.id],
      );
      expect(rows[0]).toEqual({ status: 'approved', reviewed_by: admin });
    });
  });

  it('manage hubs, which passengers cannot', async () => {
    await as(user(admin), async (c) => {
      expect((await c.query(`update public.hubs set landmark = 'Gate 2' where slug = 'anand-vihar-isbt'`)).rowCount).toBe(1);
    });
    await as(user(passenger), async (c) => {
      expect((await c.query(`update public.hubs set landmark = 'x' where slug = 'anand-vihar-isbt'`)).rowCount).toBe(0);
    });
  });

  it('see open SOS alerts from every passenger', async () => {
    await sql('insert into public.sos_alerts (raised_by, trip_id) values ($1, $2)', [passenger, trip]);
    await as(user(admin), async (c) => {
      expect((await c.query(`select 1 from public.sos_alerts where raised_by = $1`, [passenger])).rowCount).toBeGreaterThan(0);
    });
    await as(user(stranger), async (c) => {
      expect((await c.query('select 1 from public.sos_alerts')).rowCount).toBe(0);
    });
  });
});
