import { z } from 'zod';

/**
 * The database's enum types, with their values in migration order. A test in
 * supabase/tests compares these lists with the live database, so they cannot drift.
 */
export const DB_ENUMS = {
  user_role: ['passenger', 'driver', 'admin'],
  gender: ['female', 'male', 'other', 'undisclosed'],
  stop_kind: ['pickup', 'drop'],
  seat_class: ['front', 'middle', 'third_row'],
  kyc_status: ['draft', 'submitted', 'approved', 'rejected', 'suspended'],
  plate_type: ['commercial', 'private'],
  vehicle_status: ['pending', 'approved', 'rejected', 'suspended'],
  kyc_doc_type: ['driving_licence', 'police_verification', 'photo', 'vehicle_rc', 'permit', 'insurance'],
  review_status: ['pending', 'approved', 'rejected'],
  booking_mode: ['seat', 'whole_vehicle'],
  trip_status: ['draft', 'scheduled', 'booking_closed', 'in_progress', 'completed', 'cancelled'],
  seat_status: ['available', 'held', 'booked', 'blocked'],
  booking_status: ['pending_payment', 'confirmed', 'completed', 'cancelled', 'expired'],
  cancel_actor: ['passenger', 'driver', 'admin', 'system'],
  booking_seat_status: ['active', 'cancelled', 'released'],
  payment_status: ['created', 'authorized', 'captured', 'failed'],
  refund_reason: ['passenger_cancellation', 'driver_cancellation', 'paid_after_hold_expired', 'admin_decision', 'duplicate_payment'],
  refund_status: ['pending', 'processed', 'failed'],
  ledger_entry_type: ['trip_fare', 'commission', 'refund_reversal', 'adjustment', 'payout'],
  payout_status: ['pending', 'paid', 'failed', 'cancelled'],
  face_match_status: ['not_checked', 'matched', 'mismatch'],
  sos_status: ['open', 'acknowledged', 'resolved'],
  sms_purpose: ['sos_oncall', 'sos_backup'],
  sms_status: ['queued', 'sending', 'sent', 'failed', 'not_sent'],
  rating_direction: ['passenger_to_driver', 'driver_to_passenger'],
  complaint_category: [
    'driver_behaviour',
    'vehicle_condition',
    'safety',
    'payment_or_refund',
    'delay_or_no_show',
    'passenger_behaviour',
    'other',
  ],
  complaint_status: ['open', 'in_review', 'resolved', 'rejected'],
  route_claim_status: ['pending', 'active', 'completed', 'cancelled'],
  route_claim_segment_status: ['accepted', 'active', 'completed', 'cancelled'],
  chain_booking_status: ['confirmed', 'cancelled', 'completed'],
} as const;

export type DbEnumName = keyof typeof DB_ENUMS;
export type DbEnum<Name extends DbEnumName> = (typeof DB_ENUMS)[Name][number];

export type UserRole = DbEnum<'user_role'>;
export type Gender = DbEnum<'gender'>;
export type StopKind = DbEnum<'stop_kind'>;
export type KycStatus = DbEnum<'kyc_status'>;
export type KycDocType = DbEnum<'kyc_doc_type'>;
export type VehicleStatus = DbEnum<'vehicle_status'>;
export type BookingMode = DbEnum<'booking_mode'>;
export type TripStatus = DbEnum<'trip_status'>;
export type SeatStatus = DbEnum<'seat_status'>;
export type BookingStatus = DbEnum<'booking_status'>;
export type PaymentStatus = DbEnum<'payment_status'>;
export type ComplaintStatus = DbEnum<'complaint_status'>;

export const userRoleSchema = z.enum(DB_ENUMS.user_role);
export const genderSchema = z.enum(DB_ENUMS.gender);
export const seatClassSchema = z.enum(DB_ENUMS.seat_class);
export const kycDocTypeSchema = z.enum(DB_ENUMS.kyc_doc_type);
export const tripStatusSchema = z.enum(DB_ENUMS.trip_status);
export const seatStatusSchema = z.enum(DB_ENUMS.seat_status);
export const bookingStatusSchema = z.enum(DB_ENUMS.booking_status);

/** Documents a driver must have approved before the driver can be approved. */
export const DRIVER_KYC_DOCS = [
  'driving_licence',
  'police_verification',
  'photo',
] as const satisfies readonly KycDocType[];

/** Documents each vehicle must have approved before the vehicle can be approved. */
export const VEHICLE_KYC_DOCS = ['vehicle_rc', 'permit', 'insurance'] as const satisfies readonly KycDocType[];
