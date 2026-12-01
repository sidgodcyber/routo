/** Words and badge colours for statuses, so every Routo Partner screen says the same thing. */
import type { DocState, KycStatus, TripStatus, VehicleStatus } from '@routo/shared';
import type { BadgeTone } from '@routo/ui';

export interface Badge {
  label: string;
  tone: BadgeTone;
}

export const DOC_STATE: Record<DocState, Badge> = {
  missing: { label: 'Not uploaded', tone: 'neutral' },
  pending: { label: 'Waiting for review', tone: 'waiting' },
  approved: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Upload again', tone: 'bad' },
  expired: { label: 'Expired', tone: 'bad' },
};

export const KYC_STATUS: Record<KycStatus, Badge> = {
  draft: { label: 'Not sent yet', tone: 'neutral' },
  submitted: { label: 'Waiting for review', tone: 'waiting' },
  approved: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Needs changes', tone: 'bad' },
  suspended: { label: 'On hold', tone: 'bad' },
};

export const VEHICLE_STATUS: Record<VehicleStatus, Badge> = {
  pending: { label: 'Waiting for review', tone: 'waiting' },
  approved: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Needs changes', tone: 'bad' },
  suspended: { label: 'On hold', tone: 'bad' },
};

export const TRIP_STATUS: Record<TripStatus, Badge> = {
  draft: { label: 'Draft', tone: 'neutral' },
  scheduled: { label: 'Listed', tone: 'good' },
  booking_closed: { label: 'Bookings closed', tone: 'waiting' },
  in_progress: { label: 'On the way', tone: 'good' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};

export const SEAT_CLASS: Record<'front' | 'middle' | 'third_row', string> = {
  front: 'Front',
  middle: 'Middle row',
  third_row: 'Third row',
};
