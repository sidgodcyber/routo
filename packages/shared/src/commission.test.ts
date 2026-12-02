import { describe, expect, it } from 'vitest';
import { assertCommissionBps, commissionOn } from './commission.ts';
import { returnDealSaving } from './return-deal.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  MAX_COMMISSION_BPS,
  platformSettingsFromRow,
  platformSettingsSchema,
  platformSettingsToRow,
} from './settings.ts';

describe('commission', () => {
  it('defaults to 12%', () => {
    expect(DEFAULT_PLATFORM_SETTINGS.commissionBps).toBe(1200);
    expect(commissionOn(100_000, DEFAULT_PLATFORM_SETTINGS.commissionBps)).toBe(12_000);
  });

  it('rounds to the nearest paisa', () => {
    expect(commissionOn(61_905, 1200)).toBe(7_429); // 7428.6
    expect(commissionOn(61_903, 1200)).toBe(7_428); // 7428.36
  });

  it('allows anything from 0% to 20%', () => {
    expect(commissionOn(100_000, 0)).toBe(0);
    expect(commissionOn(100_000, 2000)).toBe(20_000);
    expect(MAX_COMMISSION_BPS).toBe(2000);
  });

  it('refuses a rate above the 20% hard maximum', () => {
    expect(() => commissionOn(100_000, 2001)).toThrow(/20%/);
    expect(() => assertCommissionBps(2500)).toThrow(RangeError);
  });

  it('refuses negative and fractional rates', () => {
    expect(() => assertCommissionBps(-1)).toThrow(RangeError);
    expect(() => assertCommissionBps(1200.5)).toThrow(RangeError);
  });

  it('never exceeds the fare', () => {
    for (let fare = 0; fare <= 5_000; fare += 1) {
      expect(commissionOn(fare, 2000)).toBeLessThanOrEqual(fare);
    }
  });
});

describe('platform settings', () => {
  it('accepts the defaults', () => {
    expect(platformSettingsSchema.parse(DEFAULT_PLATFORM_SETTINGS)).toEqual(DEFAULT_PLATFORM_SETTINGS);
  });

  it('rejects commission above 20% the same way the database does', () => {
    expect(platformSettingsSchema.safeParse({ ...DEFAULT_PLATFORM_SETTINGS, commissionBps: 2000 }).success).toBe(true);
    expect(platformSettingsSchema.safeParse({ ...DEFAULT_PLATFORM_SETTINGS, commissionBps: 2001 }).success).toBe(false);
  });

  it('rejects a seat hold of zero minutes', () => {
    expect(platformSettingsSchema.safeParse({ ...DEFAULT_PLATFORM_SETTINGS, seatHoldMinutes: 0 }).success).toBe(false);
  });

  it('reads a database row', () => {
    const row = {
      id: true,
      commission_bps: 1200,
      gst_rate_bps: 500,
      seat_hold_minutes: 8,
      booking_cutoff_minutes: 60,
      cancellation_window_hours: 24,
      cancellation_fee_bps: 1000,
      cancellation_fee_cap_paise: 10000,
      refund_after_booking_close: false,
      complaint_response_hours: 48,
      police_verification_max_age_months: 6,
      max_held_seats_per_account: 6,
      unpaid_holds_per_trip_limit: 3,
      unpaid_hold_block_hours: 6,
      payment_window_minutes: 10,
      trip_start_window_minutes: 30,
      sos_backup_after_minutes: 2,
      updated_at: '2026-11-17T00:00:00Z',
      updated_by: null,
    };
    expect(platformSettingsFromRow(row)).toEqual(DEFAULT_PLATFORM_SETTINGS);
  });

  it('writes back the same columns it reads', () => {
    const changed = { ...DEFAULT_PLATFORM_SETTINGS, commissionBps: 1500, sosBackupAfterMinutes: 3 };
    expect(platformSettingsFromRow(platformSettingsToRow(changed))).toEqual(changed);
  });
});

describe('return deal saving', () => {
  it('always comes with the fare it is compared against', () => {
    expect(returnDealSaving(65_000, 97_000)).toEqual({
      pricePaise: 65_000,
      comparedWithPaise: 97_000,
      savingPaise: 32_000,
      basis: 'route_reference_fare',
    });
  });

  it('shows nothing when the route has no reference fare', () => {
    expect(returnDealSaving(65_000, null)).toBeNull();
    expect(returnDealSaving(65_000, undefined)).toBeNull();
  });

  it('shows nothing when the price is not below the reference fare', () => {
    expect(returnDealSaving(97_000, 97_000)).toBeNull();
    expect(returnDealSaving(99_000, 97_000)).toBeNull();
  });
});
