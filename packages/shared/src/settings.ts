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
});

export type PlatformSettingsRow = z.infer<typeof platformSettingsRowSchema>;

export function platformSettingsFromRow(row: unknown): PlatformSettings {
  const r = platformSettingsRowSchema.parse(row);
  return platformSettingsSchema.parse({
    commissionBps: r.commission_bps,
    gstRateBps: r.gst_rate_bps,
    seatHoldMinutes: r.seat_hold_minutes,
    bookingCutoffMinutes: r.booking_cutoff_minutes,
    cancellationWindowHours: r.cancellation_window_hours,
    cancellationFeeBps: r.cancellation_fee_bps,
    cancellationFeeCapPaise: r.cancellation_fee_cap_paise,
    refundAfterBookingClose: r.refund_after_booking_close,
    complaintResponseHours: r.complaint_response_hours,
    policeVerificationMaxAgeMonths: r.police_verification_max_age_months,
  });
}
