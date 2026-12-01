import { describe, expect, it } from 'vitest';
import { type LayoutSeat, type TripFormInput, parseTripForm, seatPrices, stopSchedule, tripEarnings } from './trip-form.ts';

const SUV_6_BENCH: LayoutSeat[] = [
  { seat_code: '1A', seat_class: 'front' },
  { seat_code: '2A', seat_class: 'middle' },
  { seat_code: '2B', seat_class: 'middle' },
  { seat_code: '2C', seat_class: 'middle' },
  { seat_code: '3A', seat_class: 'third_row' },
  { seat_code: '3C', seat_class: 'third_row' },
];

const NOW = new Date('2026-12-01T04:30:00Z'); // 10:00 in India
const context = { now: NOW, bookingCutoffMinutes: 60, seats: SUV_6_BENCH };

const input: TripFormInput = {
  routeId: 'route-1',
  vehicleId: 'vehicle-1',
  date: '2026-12-03',
  time: '6:30',
  basePrice: '650',
  frontExtra: '50',
  thirdRowDiscount: '100',
  pickupHubIds: ['haldwani', 'rudrapur'],
  dropHubIds: ['anand-vihar'],
  returnDeal: false,
};

describe('the create-trip form', () => {
  it('becomes the arguments of create_trip(), with only the seats that differ from the base', () => {
    const result = parseTripForm(input, context);
    expect(result).toEqual({
      ok: true,
      args: {
        p_vehicle_id: 'vehicle-1',
        p_route_id: 'route-1',
        p_departure_at: '2026-12-03T01:00:00.000Z',
        p_base_seat_price_paise: 65_000,
        p_pickup_hub_ids: ['haldwani', 'rudrapur'],
        p_drop_hub_ids: ['anand-vihar'],
        p_seat_adjustments: { '1A': 5_000, '3A': -10_000, '3C': -10_000 },
        p_is_return_deal: false,
      },
      seats: [
        { seatCode: '1A', seatClass: 'front', pricePaise: 70_000 },
        { seatCode: '2A', seatClass: 'middle', pricePaise: 65_000 },
        { seatCode: '2B', seatClass: 'middle', pricePaise: 65_000 },
        { seatCode: '2C', seatClass: 'middle', pricePaise: 65_000 },
        { seatCode: '3A', seatClass: 'third_row', pricePaise: 55_000 },
        { seatCode: '3C', seatClass: 'third_row', pricePaise: 55_000 },
      ],
    });
  });

  it('accepts blank adjustments and prices written with ₹ and commas', () => {
    const result = parseTripForm({ ...input, basePrice: '₹1,200', frontExtra: '', thirdRowDiscount: ' ' }, context);
    expect(result.ok && result.args.p_base_seat_price_paise).toBe(120_000);
    expect(result.ok && result.args.p_seat_adjustments).toEqual({});
  });

  it('says what is missing next to each field', () => {
    const result = parseTripForm(
      {
        ...input,
        routeId: undefined,
        vehicleId: undefined,
        date: undefined,
        time: '25:00',
        basePrice: '',
        pickupHubIds: [],
        dropHubIds: [],
      },
      { ...context, seats: null },
    );
    expect(result).toEqual({
      ok: false,
      errors: {
        routeId: 'Choose a route',
        vehicleId: 'Choose a vehicle',
        date: 'Choose a day',
        time: 'Enter the time as HH:MM, for example 06:30',
        basePrice: 'Enter the seat price',
        pickupHubIds: 'Choose at least one pickup',
        dropHubIds: 'Choose at least one drop',
      },
    });
  });

  it('refuses a time that has passed or is inside the booking cutoff (rule 4)', () => {
    expect(parseTripForm({ ...input, date: '2026-12-01', time: '09:00' }, context)).toEqual({
      ok: false,
      errors: { time: 'That time has already passed' },
    });
    expect(parseTripForm({ ...input, date: '2026-12-01', time: '10:45' }, context)).toEqual({
      ok: false,
      errors: { time: 'Bookings close 60 minutes before departure, so choose a later time' },
    });
    expect(parseTripForm({ ...input, date: '2026-12-01', time: '11:01' }, context).ok).toBe(true);
  });

  it('refuses prices that are not whole rupees, too high, or discounted to nothing', () => {
    const errorsFor = (patch: Partial<TripFormInput>) => {
      const result = parseTripForm({ ...input, ...patch }, context);
      return result.ok ? {} : result.errors;
    };
    expect(errorsFor({ basePrice: '650.50' })).toEqual({ basePrice: 'Enter whole rupees, for example 650' });
    expect(errorsFor({ basePrice: '0' })).toEqual({ basePrice: 'Enter whole rupees, for example 650' });
    expect(errorsFor({ basePrice: '65000' })).toEqual({ basePrice: 'Keep it under ₹10,000' });
    expect(errorsFor({ frontExtra: '-50' })).toEqual({ frontExtra: 'Enter whole rupees, or leave it blank' });
    expect(errorsFor({ thirdRowDiscount: '650' })).toEqual({
      thirdRowDiscount: 'The discount must be less than the seat price',
    });
  });
});

describe('seat prices and earnings', () => {
  it('a sedan has no third row, so the discount changes nothing', () => {
    const sedan: LayoutSeat[] = [
      { seat_code: '1A', seat_class: 'front' },
      { seat_code: '2A', seat_class: 'middle' },
    ];
    expect(seatPrices(sedan, 65_000, { frontPremiumPaise: 0, thirdRowDiscountPaise: 10_000 }).map((s) => s.pricePaise)).toEqual([
      65_000, 65_000,
    ]);
  });

  it('shows what the driver keeps after GST and commission (D2, D3)', () => {
    const earnings = tripEarnings(
      [{ seatCode: '2A', seatClass: 'middle', pricePaise: 65_000 }],
      { gstRateBps: 500, commissionBps: 1200 },
    );
    // The worked example in DECISIONS.md: ₹650 is fare ₹619.05, commission ₹74.29, driver ₹544.76.
    expect(earnings.perSeat[0]?.breakdown.driverNetPaise).toBe(54_476);
    expect(earnings.full).toEqual({ pricePaise: 65_000, driverNetPaise: 54_476 });
  });
});

describe('stopSchedule', () => {
  const hubs = [
    { hubId: 'kathgodam', name: 'Kathgodam', kind: 'pickup' as const, seq: 1, offsetMinutes: 0 },
    { hubId: 'haldwani', name: 'Haldwani', kind: 'pickup' as const, seq: 2, offsetMinutes: 20 },
    { hubId: 'rudrapur', name: 'Rudrapur', kind: 'pickup' as const, seq: 3, offsetMinutes: 75 },
    { hubId: 'kashmere', name: 'Kashmere Gate', kind: 'drop' as const, seq: 2, offsetMinutes: 390 },
  ];

  it('times stops from the first chosen pickup, as create_trip() does', () => {
    const schedule = stopSchedule(hubs, new Set(['haldwani', 'rudrapur', 'kashmere']), new Date('2031-03-10T04:30:00Z'));
    expect(schedule.map((s) => [s.hubId, s.at.toISOString()])).toEqual([
      ['haldwani', '2031-03-10T04:30:00.000Z'],
      ['rudrapur', '2031-03-10T05:25:00.000Z'],
      ['kashmere', '2031-03-10T10:40:00.000Z'],
    ]);
  });

  it('is empty until a pickup is chosen', () => {
    expect(stopSchedule(hubs, new Set(['kashmere']), new Date())).toEqual([]);
  });
});
