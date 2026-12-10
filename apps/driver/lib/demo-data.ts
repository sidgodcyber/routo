import type { Account, KycDocument, LayoutSeat, TripStatus } from '@routo/shared';
import type { ChainClaim, Manifest, PartnerData, TripDetail } from '@routo/mobile';

/** The driver the demo signs in as. A real-looking ID, but nothing talks to a server. */
export const DEMO_DRIVER_ID = '00000000-0000-0000-0000-000000000002';

export const DEMO_ACCOUNT: Account = {
  user_id: DEMO_DRIVER_ID,
  phone: '919876543211',
  full_name: 'Amit Singh',
  gender: 'male',
  emergency_contact_name: 'Sunita Singh',
  emergency_contact_phone: '919876500002',
  profile_complete: true,
  roles: ['passenger', 'driver'],
  driver_kyc_status: 'approved',
};

/** "2026-12-08T00:30:00.000Z" for 06:00 in India, `offsetDays` from today. */
function istIso(offsetDays: number, hour: number, minute: number): string {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + offsetDays, hour - 5, minute - 30)).toISOString();
}

const SUV_SEATS: LayoutSeat[] = [
  { seat_code: '1A', seat_class: 'front' },
  { seat_code: '2A', seat_class: 'middle' },
  { seat_code: '2B', seat_class: 'middle' },
  { seat_code: '2C', seat_class: 'middle' },
  { seat_code: '3A', seat_class: 'third_row' },
  { seat_code: '3C', seat_class: 'third_row' },
];

const DEMO_DOCUMENTS: KycDocument[] = [
  {
    id: 'demo-doc-licence',
    doc_type: 'driving_licence',
    vehicle_id: null,
    storage_path: 'demo/amit-licence.jpg',
    doc_number: 'UK0420180001234',
    expires_on: '2029-08-14',
    issued_on: null,
    status: 'approved',
    review_note: null,
    created_at: '2026-10-02T09:15:00.000Z',
  },
  {
    id: 'demo-doc-police',
    doc_type: 'police_verification',
    vehicle_id: null,
    storage_path: 'demo/amit-police.pdf',
    doc_number: null,
    expires_on: null,
    issued_on: '2026-06-18',
    status: 'approved',
    review_note: null,
    created_at: '2026-10-02T09:18:00.000Z',
  },
  {
    id: 'demo-doc-photo',
    doc_type: 'photo',
    vehicle_id: null,
    storage_path: 'demo/amit-photo.jpg',
    doc_number: null,
    expires_on: null,
    issued_on: null,
    status: 'approved',
    review_note: null,
    created_at: '2026-10-02T09:21:00.000Z',
  },
  {
    id: 'demo-doc-rc',
    doc_type: 'vehicle_rc',
    vehicle_id: 'demo-vehicle-1',
    storage_path: 'demo/innova-rc.jpg',
    doc_number: null,
    expires_on: null,
    issued_on: null,
    status: 'approved',
    review_note: null,
    created_at: '2026-10-03T11:00:00.000Z',
  },
  {
    id: 'demo-doc-permit',
    doc_type: 'permit',
    vehicle_id: 'demo-vehicle-1',
    storage_path: 'demo/innova-permit.jpg',
    doc_number: 'UK/PERMIT/2026/8842',
    expires_on: '2027-03-31',
    issued_on: null,
    status: 'approved',
    review_note: null,
    created_at: '2026-10-03T11:04:00.000Z',
  },
  {
    id: 'demo-doc-insurance',
    doc_type: 'insurance',
    vehicle_id: 'demo-vehicle-1',
    storage_path: 'demo/innova-insurance.pdf',
    doc_number: 'ICICI-LOM-8821347',
    expires_on: '2027-01-22',
    issued_on: null,
    status: 'approved',
    review_note: null,
    created_at: '2026-10-03T11:08:00.000Z',
  },
];

export const DEMO_PARTNER_DATA: PartnerData = {
  driver: {
    user_id: DEMO_DRIVER_ID,
    display_name: 'Amit Singh',
    kyc_status: 'approved',
    kyc_rejection_reason: null,
    kyc_submitted_at: '2026-10-02T09:25:00.000Z',
    rating_avg: null,
    rating_count: 0,
  },
  documents: DEMO_DOCUMENTS,
  vehicles: [
    {
      id: 'demo-vehicle-1',
      registration_number: 'UK04TB4821',
      make: 'Toyota',
      model: 'Innova Crysta',
      color: 'Silver',
      year: 2022,
      has_ac: true,
      status: 'approved',
      review_note: null,
      layout: {
        code: 'suv_6_bench',
        name: 'SUV or MUV, 6 passenger seats (1 front + 3 middle + 2 third row)',
        passengerSeats: 6,
        seats: SUV_SEATS,
      },
    },
  ],
};

function seats(basePaise: number, thirdRowPaise: number, booked: readonly string[]): TripDetail['seats'] {
  return [
    { code: '1A', seatClass: 'front', pricePaise: basePaise, status: booked.includes('1A') ? 'booked' : 'available' },
    { code: '2A', seatClass: 'middle', pricePaise: basePaise, status: booked.includes('2A') ? 'booked' : 'available' },
    { code: '2B', seatClass: 'middle', pricePaise: basePaise, status: booked.includes('2B') ? 'booked' : 'available' },
    { code: '2C', seatClass: 'middle', pricePaise: basePaise, status: booked.includes('2C') ? 'booked' : 'available' },
    { code: '3A', seatClass: 'third_row', pricePaise: thirdRowPaise, status: booked.includes('3A') ? 'booked' : 'available' },
    { code: '3C', seatClass: 'third_row', pricePaise: thirdRowPaise, status: booked.includes('3C') ? 'booked' : 'available' },
  ];
}

/** The partner's trips: one on the road now, one listed tomorrow, one draft. */
export function createDemoTrips(): TripDetail[] {
  return [
    {
      id: 'demo-trip-live',
      status: 'in_progress' as TripStatus,
      departureAt: istIso(0, 6, 0),
      origin: 'Haldwani',
      destination: 'Delhi',
      vehicle: 'Innova Crysta · UK04TB4821',
      basePricePaise: 65000,
      isReturnDeal: false,
      bookingClosesAt: istIso(0, 5, 30),
      comparePaise: null,
      stops: [
        { hubId: 'hub-haldwani-1', name: 'Haldwani, Uttarakhand', kind: 'pickup', seq: 0, scheduledAt: istIso(0, 6, 0) },
        { hubId: 'hub-kathgodam-1', name: 'Kathgodam Railway Station', kind: 'pickup', seq: 1, scheduledAt: istIso(0, 6, 25) },
        { hubId: 'hub-rudrapur-1', name: 'Rudrapur Transit Hub', kind: 'pickup', seq: 2, scheduledAt: istIso(0, 7, 20) },
        { hubId: 'hub-delhi-1', name: 'Delhi, NCR', kind: 'drop', seq: 3, scheduledAt: istIso(0, 11, 45) },
      ],
      seats: seats(65000, 60000, ['1A', '2A', '2B']),
    },
    {
      id: 'demo-trip-next',
      status: 'scheduled' as TripStatus,
      departureAt: istIso(1, 7, 15),
      origin: 'Haldwani',
      destination: 'Delhi',
      vehicle: 'Innova Crysta · UK04TB4821',
      basePricePaise: 65000,
      isReturnDeal: true,
      bookingClosesAt: istIso(1, 6, 45),
      comparePaise: 97000,
      stops: [
        { hubId: 'hub-haldwani-1', name: 'Haldwani, Uttarakhand', kind: 'pickup', seq: 0, scheduledAt: istIso(1, 7, 15) },
        { hubId: 'hub-kathgodam-1', name: 'Kathgodam Railway Station', kind: 'pickup', seq: 1, scheduledAt: istIso(1, 7, 40) },
        { hubId: 'hub-delhi-1', name: 'Delhi, NCR', kind: 'drop', seq: 2, scheduledAt: istIso(1, 12, 50) },
      ],
      seats: seats(65000, 60000, ['1A', '2B']),
    },
    {
      id: 'demo-trip-draft',
      status: 'draft' as TripStatus,
      departureAt: istIso(2, 9, 0),
      origin: 'Haldwani',
      destination: 'Delhi',
      vehicle: 'Innova Crysta · UK04TB4821',
      basePricePaise: 70000,
      isReturnDeal: false,
      bookingClosesAt: istIso(2, 8, 30),
      comparePaise: null,
      stops: [
        { hubId: 'hub-haldwani-1', name: 'Haldwani, Uttarakhand', kind: 'pickup', seq: 0, scheduledAt: istIso(2, 9, 0) },
        { hubId: 'hub-delhi-1', name: 'Delhi, NCR', kind: 'drop', seq: 1, scheduledAt: istIso(2, 14, 45) },
      ],
      seats: seats(70000, 65000, []),
    },
  ];
}

/** Passenger lists keyed by trip. The live trip's list is already frozen. */
export function createDemoManifests(): Record<string, Manifest> {
  return {
    'demo-trip-live': {
      final: true,
      generated_at: istIso(0, 5, 30),
      booking_closes_at: istIso(0, 5, 30),
      passengers: [
        {
          seat_no: 1,
          seat_code: '1A',
          passenger_name: 'Riya Sharma',
          passenger_gender: 'female',
          women_only_adjacent: false,
          pickup_hub: 'Haldwani, Uttarakhand',
          pickup_at: istIso(0, 6, 0),
          drop_hub: 'Delhi, NCR',
          drop_at: istIso(0, 11, 45),
          booking_code: 'DW4821',
        },
        {
          seat_no: 2,
          seat_code: '2A',
          passenger_name: 'Aman Verma',
          passenger_gender: 'male',
          women_only_adjacent: false,
          pickup_hub: 'Kathgodam Railway Station',
          pickup_at: istIso(0, 6, 25),
          drop_hub: 'Delhi, NCR',
          drop_at: istIso(0, 11, 45),
          booking_code: 'DW4917',
        },
        {
          seat_no: 3,
          seat_code: '2B',
          passenger_name: 'Neha Verma',
          passenger_gender: 'female',
          women_only_adjacent: true,
          pickup_hub: 'Rudrapur Transit Hub',
          pickup_at: istIso(0, 7, 20),
          drop_hub: 'Delhi, NCR',
          drop_at: istIso(0, 11, 45),
          booking_code: 'DW5033',
        },
      ],
    },
    'demo-trip-next': {
      final: false,
      generated_at: null,
      booking_closes_at: istIso(1, 6, 45),
      passengers: [
        {
          seat_no: 1,
          seat_code: '1A',
          passenger_name: 'Harshit Singh',
          passenger_gender: 'male',
          women_only_adjacent: false,
          pickup_hub: 'Haldwani, Uttarakhand',
          pickup_at: istIso(1, 7, 15),
          drop_hub: 'Delhi, NCR',
          drop_at: istIso(1, 12, 50),
          booking_code: 'DW5128',
        },
        {
          seat_no: 3,
          seat_code: '2B',
          passenger_name: 'Priya Negi',
          passenger_gender: 'female',
          women_only_adjacent: true,
          pickup_hub: 'Kathgodam Railway Station',
          pickup_at: istIso(1, 7, 40),
          drop_hub: 'Delhi, NCR',
          drop_at: istIso(1, 12, 50),
          booking_code: 'DW5142',
        },
      ],
    },
    'demo-trip-draft': {
      final: false,
      generated_at: null,
      booking_closes_at: istIso(2, 8, 30),
      passengers: [],
    },
  };
}

/** Open chain route requests from passengers, for the Chain requests screen. */
export const DEMO_CLAIMS: ChainClaim[] = [
  {
    id: 'demo-claim-1',
    origin_hub_id: 'hub-haldwani-1',
    destination_hub_id: 'hub-delhi-1',
    origin_name: 'Haldwani, Uttarakhand',
    destination_name: 'Delhi, NCR',
    waypoint_names: ['Haldwani Bus Stand', 'Moradabad Zero Point', 'Anand Vihar ISBT'],
    waypoints: ['Haldwani', 'Moradabad', 'Delhi'],
    status: 'active',
    creator_id: '00000000-0000-0000-0000-000000000001',
    created_at: '2026-12-06T10:20:00.000Z',
    segments_count: 1,
    available_seats: 4,
    price_paise: 118000,
    transfer_wait: '15 min change at Moradabad',
    total_duration: '5h 30m',
    segments: [
      {
        id: 'demo-seg-1',
        driver_id: 'demo-driver-1',
        driver_name: 'Neha Verma',
        vehicle_label: 'Maruti XL6 · AC',
        start_seq: 0,
        end_seq: 1,
        seats_available: 4,
        price_paise: 59000,
        status: 'accepted',
      },
    ],
  },
  {
    id: 'demo-claim-2',
    origin_hub_id: 'hub-kathgodam-1',
    destination_hub_id: 'hub-noida-1',
    origin_name: 'Kathgodam Railway Station',
    destination_name: 'Noida Sector 62',
    waypoint_names: ['Kathgodam Station', 'Rudrapur Bypass', 'Moradabad Hub', 'Noida Sec 62'],
    waypoints: ['Kathgodam', 'Rudrapur', 'Moradabad', 'Noida'],
    status: 'active',
    creator_id: '00000000-0000-0000-0000-000000000001',
    created_at: '2026-12-06T12:05:00.000Z',
    segments_count: 0,
    available_seats: 4,
    price_paise: 156000,
    transfer_wait: '20 min change at Rudrapur',
    total_duration: '5h 45m',
    segments: [],
  },
];
