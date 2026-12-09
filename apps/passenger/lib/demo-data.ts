import type { Account, HubOption, MapSeat, RideResult } from '@routo/shared';
import type { BookingSummary, ChainClaim, TripLive, TripView } from '@routo/mobile';

export const DEMO_ACCOUNT: Account = {
  user_id: '00000000-0000-0000-0000-000000000001',
  phone: '919876543210',
  full_name: 'Harshit Singh',
  gender: 'male',
  emergency_contact_name: 'Vikram Singh',
  emergency_contact_phone: '919876500001',
  roles: ['passenger'],
  profile_complete: true,
  driver_kyc_status: null,
};

export const DEMO_HUBS: { from: HubOption[]; to: HubOption[] } = {
  from: [
    { hubId: 'hub-haldwani-1', hubName: 'Haldwani, Uttarakhand', cityId: 'city-haldwani', cityName: 'Haldwani' },
    { hubId: 'hub-haldwani-2', hubName: 'Kathgodam Railway Station', cityId: 'city-haldwani', cityName: 'Haldwani' },
    { hubId: 'hub-rudrapur-1', hubName: 'Rudrapur Transit Hub', cityId: 'city-rudrapur', cityName: 'Rudrapur' },
    { hubId: 'hub-delhi-1', hubName: 'Delhi, NCR', cityId: 'city-delhi', cityName: 'Delhi' },
  ],
  to: [
    { hubId: 'hub-delhi-1', hubName: 'Delhi, NCR', cityId: 'city-delhi', cityName: 'Delhi' },
    { hubId: 'hub-delhi-2', hubName: 'Anand Vihar ISBT', cityId: 'city-delhi', cityName: 'Delhi' },
    { hubId: 'hub-noida-1', hubName: 'Noida Sector 62', cityId: 'city-delhi', cityName: 'Delhi' },
    { hubId: 'hub-haldwani-1', hubName: 'Haldwani, Uttarakhand', cityId: 'city-haldwani', cityName: 'Haldwani' },
  ],
};

export interface DemoRideMeta {
  tag: 'Best Match' | 'Direct' | 'Long Distance';
  secondaryTag?: 'Shared';
  distanceKm: number;
  stopsCount: number;
  durationDisplay: string;
  savePaise: number;
  totalFarePaise: number;
  seaterLabel: string;
  registration: string;
  compatibilityPct: number;
  detourText: string;
}

export const DEMO_RIDE_META: Record<string, DemoRideMeta> = {
  'demo-trip-1': {
    tag: 'Best Match',
    secondaryTag: 'Shared',
    distanceKm: 320,
    stopsCount: 2,
    durationDisplay: '2h 45m',
    savePaise: 32000,
    totalFarePaise: 195000,
    seaterLabel: '7 Seater · AC · Luggage Space',
    registration: 'UK04TB4821',
    compatibilityPct: 85,
    detourText: 'Only 12 km extra · 18 min',
  },
  'demo-trip-2': {
    tag: 'Direct',
    distanceKm: 300,
    stopsCount: 0,
    durationDisplay: '2h 30m',
    savePaise: 21000,
    totalFarePaise: 255000,
    seaterLabel: '6 Seater · AC · Direct Express',
    registration: 'DL01RT7740',
    compatibilityPct: 92,
    detourText: 'Non-stop highway route · 0 min detour',
  },
  'demo-trip-3': {
    tag: 'Long Distance',
    distanceKm: 340,
    stopsCount: 1,
    durationDisplay: '3h 20m',
    savePaise: 28000,
    totalFarePaise: 216000,
    seaterLabel: '7 Seater · AC · Extra Legroom',
    registration: 'UK04TA9132',
    compatibilityPct: 80,
    detourText: 'Only 8 km extra · 12 min',
  },
};

export function demoRidesForDate(date: string): RideResult[] {
  return [
    {
      trip_id: 'demo-trip-1',
      pickup_stop_id: 'stop-1-p',
      pickup_hub_name: 'Haldwani, Uttarakhand',
      pickup_at: `${date}T00:30:00.000Z`, // 06:00 IST
      drop_stop_id: 'stop-1-d',
      drop_hub_name: 'Delhi, NCR',
      drop_at: `${date}T03:15:00.000Z`, // 08:45 IST
      booking_closes_at: `${date}T23:59:00.000Z`,
      seats_left: 4,
      min_price_paise: 65000,
      max_price_paise: 65000,
      is_return_deal: true,
      compare_at_fare_paise: 97000,
      vehicle_make: 'Toyota',
      vehicle_model: 'Innova Crysta',
      vehicle_color: 'Silver',
      has_ac: true,
      layout_code: '7_seater',
      driver_name: 'Amit Singh',
      driver_rating: 4.8,
      driver_rating_count: 124,
      is_own_trip: false,
    },
    {
      trip_id: 'demo-trip-2',
      pickup_stop_id: 'stop-2-p',
      pickup_hub_name: 'Haldwani, Uttarakhand',
      pickup_at: `${date}T01:45:00.000Z`, // 07:15 IST
      drop_stop_id: 'stop-2-d',
      drop_hub_name: 'Delhi, NCR',
      drop_at: `${date}T04:15:00.000Z`, // 09:45 IST
      booking_closes_at: `${date}T23:59:00.000Z`,
      seats_left: 3,
      min_price_paise: 85000,
      max_price_paise: 85000,
      is_return_deal: true,
      compare_at_fare_paise: 106000,
      vehicle_make: 'Maruti',
      vehicle_model: 'XL6',
      vehicle_color: 'White',
      has_ac: true,
      layout_code: '6_seater',
      driver_name: 'Neha Verma',
      driver_rating: 4.7,
      driver_rating_count: 98,
      is_own_trip: false,
    },
    {
      trip_id: 'demo-trip-3',
      pickup_stop_id: 'stop-3-p',
      pickup_hub_name: 'Haldwani, Uttarakhand',
      pickup_at: `${date}T03:30:00.000Z`, // 09:00 IST
      drop_stop_id: 'stop-3-d',
      drop_hub_name: 'Delhi, NCR',
      drop_at: `${date}T06:50:00.000Z`, // 12:20 IST
      booking_closes_at: `${date}T23:59:00.000Z`,
      seats_left: 5,
      min_price_paise: 72000,
      max_price_paise: 72000,
      is_return_deal: true,
      compare_at_fare_paise: 100000,
      vehicle_make: 'Kia',
      vehicle_model: 'Carens',
      vehicle_color: 'Silver',
      has_ac: true,
      layout_code: '7_seater',
      driver_name: 'Rohit Sharma',
      driver_rating: 4.9,
      driver_rating_count: 206,
      is_own_trip: false,
    },
  ];
}

export function demoSeatsForTrip(tripId: string): MapSeat[] {
  const basePrice = tripId === 'demo-trip-2' ? 85000 : tripId === 'demo-trip-3' ? 72000 : 65000;
  return [
    { seat_id: `${tripId}-1A`, seat_no: 1, seat_code: '1A', seat_class: 'front', row_no: 1, col_no: 1, price_paise: basePrice, state: 'available', women_only: false },
    { seat_id: `${tripId}-1B`, seat_no: 2, seat_code: '1B', seat_class: 'middle', row_no: 2, col_no: 1, price_paise: basePrice, state: 'available', women_only: false },
    { seat_id: `${tripId}-2A`, seat_no: 3, seat_code: '2A', seat_class: 'middle', row_no: 2, col_no: 2, price_paise: basePrice, state: 'available', women_only: false },
    { seat_id: `${tripId}-2B`, seat_no: 4, seat_code: '2B', seat_class: 'middle', row_no: 2, col_no: 3, price_paise: basePrice, state: 'available', women_only: false },
    { seat_id: `${tripId}-3A`, seat_no: 5, seat_code: '3A', seat_class: 'third_row', row_no: 3, col_no: 1, price_paise: basePrice, state: 'taken', women_only: false },
    { seat_id: `${tripId}-3B`, seat_no: 6, seat_code: '3B', seat_class: 'third_row', row_no: 3, col_no: 2, price_paise: basePrice, state: 'taken', women_only: false },
    { seat_id: `${tripId}-4A`, seat_no: 7, seat_code: '4A', seat_class: 'third_row', row_no: 3, col_no: 3, price_paise: basePrice, state: 'taken', women_only: false },
  ];
}

export function demoTripView(tripId: string, date: string): TripView {
  const rides = demoRidesForDate(date);
  const ride = rides.find((r) => r.trip_id === tripId) ?? rides[0]!;
  return {
    listing: {
      trip_id: ride.trip_id,
      status: 'scheduled',
      departure_at: ride.pickup_at,
      booking_closes_at: '2099-12-31T23:59:00.000Z',
      is_return_deal: ride.is_return_deal,
      compare_at_fare_paise: ride.compare_at_fare_paise,
      notes: 'Clean AC cab, smooth highway drive via Rudrapur & Moradabad.',
      vehicle_make: ride.vehicle_make,
      vehicle_model: ride.vehicle_model,
      vehicle_color: ride.vehicle_color,
      has_ac: ride.has_ac,
      layout_code: ride.layout_code,
      registration_number: DEMO_RIDE_META[ride.trip_id]?.registration ?? 'UK04TB4821',
      driver_name: ride.driver_name,
      driver_rating: ride.driver_rating,
      driver_rating_count: ride.driver_rating_count,
      origin_city: 'Haldwani',
      dest_city: 'Delhi',
      is_own_trip: false,
    },
    stops: [
      { id: ride.pickup_stop_id, kind: 'pickup', scheduled_at: ride.pickup_at, hubName: 'Haldwani, Uttarakhand', landmark: 'Near Bus Stand' },
      { id: ride.drop_stop_id, kind: 'drop', scheduled_at: ride.drop_at, hubName: 'Delhi, NCR', landmark: 'Anand Vihar ISBT' },
    ],
    seats: demoSeatsForTrip(ride.trip_id),
  };
}

export interface DemoCoPassenger {
  name: string;
  route: string;
  timeAndSeat: string;
}

export const DEMO_COPASSENGERS: DemoCoPassenger[] = [
  { name: 'Riya Sharma', route: 'Haldwani → Delhi', timeAndSeat: '6:15 AM · 1 seat' },
  { name: 'Aman Verma', route: 'Haldwani → Delhi', timeAndSeat: '6:30 AM · 1 seat' },
];

/** Tomorrow, so the sample booking always shows under "Upcoming". */
export const DEMO_DAY = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
})();

export const INITIAL_DEMO_BOOKING: BookingSummary = {
  id: 'demo-booking-1',
  code: 'RT8429',
  status: 'confirmed',
  totalPaise: 65000,
  gstPaise: 3100,
  holdExpiresAt: null,
  cancelReason: null,
  cancelledBy: null,
  createdAt: new Date().toISOString(),
  refundPaise: 0,
  cancellationFeePaise: 0,
  refunds: [],
  tripId: 'demo-trip-1',
  origin: 'Haldwani',
  destination: 'Delhi',
  pickup: { hubName: 'Haldwani, Uttarakhand', at: `${DEMO_DAY}T00:30:00.000Z`, lat: 29.2183, lng: 79.513 },
  drop: { hubName: 'Delhi, NCR', at: `${DEMO_DAY}T03:15:00.000Z`, lat: 28.6469, lng: 77.316 },
  seats: [
    {
      seatCode: '1A',
      passengerName: 'Harshit Singh',
      passengerGender: 'male',
      womenOnlyNeighbours: false,
      pricePaise: 65000,
    },
  ],
};

/** The car and driver shown on a demo booking or live-tracking screen. */
export function demoVehicleForTrip(tripId: string) {
  const rides = demoRidesForDate('2000-01-01');
  const ride = rides.find((r) => r.trip_id === tripId) ?? rides[0]!;
  return {
    vehicle_make: ride.vehicle_make,
    vehicle_model: ride.vehicle_model,
    vehicle_color: ride.vehicle_color,
    registration_number: DEMO_RIDE_META[ride.trip_id]?.registration ?? 'UK04TB4821',
    driver_name: ride.driver_name,
  };
}

export const DEMO_TRIP_LIVE: TripLive = {
  status: 'in_progress',
  started_at: '2026-12-03T00:30:00.000Z',
  ended_at: null,
  position: {
    lat: 28.865,
    lng: 78.84,
    recorded_at: new Date().toISOString(),
    speed_mps: 22,
    heading: 245,
  },
  trail: [
    [29.2183, 79.513],
    [29.05, 79.32],
    [28.8386, 78.7733],
    [28.865, 78.84],
  ],
};

export const INITIAL_DEMO_CHAINS: ChainClaim[] = [
  {
    id: 'chain-demo-1',
    origin_hub_id: 'hub-haldwani-1',
    destination_hub_id: 'hub-delhi-1',
    origin_name: 'Haldwani, Uttarakhand',
    destination_name: 'Delhi, NCR',
    waypoints: ['hub-haldwani-1', 'hub-moradabad-1', 'hub-delhi-1'],
    waypoint_names: ['Haldwani Bus Stand', 'Moradabad Zero Point', 'Anand Vihar ISBT'],
    status: 'active',
    creator_id: DEMO_ACCOUNT.user_id,
    created_at: new Date().toISOString(),
    segments_count: 2,
    available_seats: 3,
    price_paise: 59000,
    transfer_wait: '15 min change at Moradabad',
    total_duration: '5h 30m',
    segments: [
      {
        id: 'seg-1',
        driver_id: 'drv-1',
        driver_name: 'Amit Singh',
        vehicle_label: 'Innova Crysta · AC',
        start_seq: 0,
        end_seq: 1,
        seats_available: 3,
        price_paise: 29000,
        status: 'accepted',
      },
      {
        id: 'seg-2',
        driver_id: 'drv-2',
        driver_name: 'Rohit Sharma',
        vehicle_label: 'Kia Carens · AC',
        start_seq: 1,
        end_seq: 2,
        seats_available: 4,
        price_paise: 30000,
        status: 'accepted',
      },
    ],
  },
  {
    id: 'chain-demo-2',
    origin_hub_id: 'hub-haldwani-2',
    destination_hub_id: 'hub-noida-1',
    origin_name: 'Kathgodam Railway Station',
    destination_name: 'Noida Sector 62',
    waypoints: ['hub-haldwani-2', 'hub-rudrapur-1', 'hub-moradabad-1', 'hub-noida-1'],
    waypoint_names: ['Kathgodam Station', 'Rudrapur Bypass', 'Moradabad Hub', 'Noida Sec 62'],
    status: 'active',
    creator_id: DEMO_ACCOUNT.user_id,
    created_at: new Date().toISOString(),
    segments_count: 2,
    available_seats: 4,
    price_paise: 64000,
    transfer_wait: '20 min change at Rudrapur',
    total_duration: '5h 45m',
    segments: [
      {
        id: 'seg-3',
        driver_id: 'drv-3',
        driver_name: 'Neha Verma',
        vehicle_label: 'Maruti XL6 · AC',
        start_seq: 0,
        end_seq: 1,
        seats_available: 4,
        price_paise: 18000,
        status: 'accepted',
      },
      {
        id: 'seg-4',
        driver_id: 'drv-4',
        driver_name: 'Karan Bisht',
        vehicle_label: 'Toyota Ertiga · AC',
        start_seq: 1,
        end_seq: 3,
        seats_available: 4,
        price_paise: 46000,
        status: 'accepted',
      },
    ],
  },
  {
    id: 'chain-demo-3',
    origin_hub_id: 'hub-haldwani-1',
    destination_hub_id: 'hub-delhi-2',
    origin_name: 'Haldwani, Uttarakhand',
    destination_name: 'Anand Vihar ISBT',
    waypoints: ['hub-haldwani-1', 'hub-rudrapur-1', 'hub-delhi-2'],
    waypoint_names: ['Haldwani Bus Stand', 'Rudrapur Transit Hub', 'Anand Vihar ISBT'],
    status: 'pending',
    creator_id: DEMO_ACCOUNT.user_id,
    created_at: new Date().toISOString(),
    segments_count: 1,
    available_seats: 4,
    price_paise: 62000,
    transfer_wait: 'Waiting for Leg 2 driver',
    total_duration: '5h 15m',
    segments: [
      {
        id: 'seg-5',
        driver_id: 'drv-5',
        driver_name: 'Suresh Joshi',
        vehicle_label: 'Swift Dzire · AC',
        start_seq: 0,
        end_seq: 1,
        seats_available: 4,
        price_paise: 19000,
        status: 'accepted',
      },
    ],
  },
];
