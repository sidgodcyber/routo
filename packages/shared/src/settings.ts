import { z } from 'zod';

/** Rule 1: a vehicle can never have more than 6 bookable passenger seats. */
export const MAX_BOOKABLE_SEATS = 6;

/** Rule 9: commission is configurable, but never above 20%. */
export const MAX_COMMISSION_BPS = 2000;
export const DEFAULT_COMMISSION_BPS = 1200;

/**
 * The platform's configurable values. Mirrors the `platform_settings` table,
 * including its limits, so the admin form rejects what the database would.
 */
export const platformSettingsSchema = z.object({
  commissionBps: z.int().min(0).max(MAX_COMMISSION_BPS),
  gstRateBps: z.int().min(0).max(2800),
  seatHoldMinutes: z.int().min(1).max(30),
  bookingCutoffMinutes: z.int().min(0).max(1440),
  cancellationWindowHours: z.int().min(0).max(720),
  cancellationFeeBps: z.int().min(0).max(10_000),
  cancellationFeeCapPaise: z.int().min(0),
  refundAfterBookingClose: z.boolean(),
  complaintResponseHours: z.int().min(1).max(720),
  /** Police certificates older than this are flagged on the review page (D68). */
  policeVerificationMaxAgeMonths: z.int().min(1).max(36),
  /** D67, D75: limits on holding seats without paying. */
  maxHeldSeatsPerAccount: z.int().min(1).max(30),
  unpaidHoldsPerTripLimit: z.int().min(1).max(20),
  unpaidHoldBlockHours: z.int().min(1).max(72),
  /** Starting to pay extends a hold once, to this (D71). */
  paymentWindowMinutes: z.int().min(1).max(30),
  /** How early before departure a driver may start the trip (D78). */
  tripStartWindowMinutes: z.int().min(0).max(180),
  /** An SOS still open after this texts the backup number (D81, D82). */
  sosBackupAfterMinutes: z.int().min(1).max(30),
});

export type PlatformSettings = z.infer<typeof platformSettingsSchema>;

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  commissionBps: DEFAULT_COMMISSION_BPS,
  gstRateBps: 500,
  seatHoldMinutes: 8,
  bookingCutoffMinutes: 60,
  cancellationWindowHours: 24,
  cancellationFeeBps: 1000,
  cancellationFeeCapPaise: 10_000,
  refundAfterBookingClose: false,
  complaintResponseHours: 48,
  policeVerificationMaxAgeMonths: 6,
  maxHeldSeatsPerAccount: 6,
  unpaidHoldsPerTripLimit: 3,
  unpaidHoldBlockHours: 6,
  paymentWindowMinutes: 10,
  tripStartWindowMinutes: 30,
  sosBackupAfterMinutes: 2,
};

/** The `platform_settings` row as the database returns it. */
export const platformSettingsRowSchema = z.object({
  commission_bps: z.number(),
  gst_rate_bps: z.number(),
  seat_hold_minutes: z.number(),
  booking_cutoff_minutes: z.number(),
  cancellation_window_hours: z.number(),
  cancellation_fee_bps: z.number(),
  cancellation_fee_cap_paise: z.number(),
  refund_after_booking_close: z.boolean(),
  complaint_response_hours: z.number(),
  police_verification_max_age_months: z.number(),
  max_held_seats_per_account: z.number(),
  unpaid_holds_per_trip_limit: z.number(),
  unpaid_hold_block_hours: z.number(),
  payment_window_minutes: z.number(),
  trip_start_window_minutes: z.number(),
  sos_backup_after_minutes: z.number(),
});

export type PlatformSettingsRow = z.infer<typeof platformSettingsRowSchema>;

/** Each setting's column in `platform_settings`. */
export const SETTINGS_COLUMNS = {
  commissionBps: 'commission_bps',
  gstRateBps: 'gst_rate_bps',
  seatHoldMinutes: 'seat_hold_minutes',
  bookingCutoffMinutes: 'booking_cutoff_minutes',
  cancellationWindowHours: 'cancellation_window_hours',
  cancellationFeeBps: 'cancellation_fee_bps',
  cancellationFeeCapPaise: 'cancellation_fee_cap_paise',
  refundAfterBookingClose: 'refund_after_booking_close',
  complaintResponseHours: 'complaint_response_hours',
  policeVerificationMaxAgeMonths: 'police_verification_max_age_months',
  maxHeldSeatsPerAccount: 'max_held_seats_per_account',
  unpaidHoldsPerTripLimit: 'unpaid_holds_per_trip_limit',
  unpaidHoldBlockHours: 'unpaid_hold_block_hours',
  paymentWindowMinutes: 'payment_window_minutes',
  tripStartWindowMinutes: 'trip_start_window_minutes',
  sosBackupAfterMinutes: 'sos_backup_after_minutes',
} as const satisfies Record<keyof PlatformSettings, keyof PlatformSettingsRow>;

export function platformSettingsFromRow(row: unknown): PlatformSettings {
  const r = platformSettingsRowSchema.parse(row);
  const settings = Object.fromEntries(Object.entries(SETTINGS_COLUMNS).map(([key, column]) => [key, r[column]]));
  return platformSettingsSchema.parse(settings);
}

/** The columns to write for a set of settings. */
export function platformSettingsToRow(settings: PlatformSettings): PlatformSettingsRow {
  return Object.fromEntries(Object.entries(SETTINGS_COLUMNS).map(([key, column]) => [column, settings[key as keyof PlatformSettings]])) as PlatformSettingsRow;
}
