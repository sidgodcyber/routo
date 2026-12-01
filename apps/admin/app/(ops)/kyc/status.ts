import type { KycStatus, VehicleStatus } from '@routo/shared';

type Pill = { label: string; className: string };

export const KYC_PILL: Record<KycStatus, Pill> = {
  draft: { label: 'Not sent yet', className: 'pill' },
  submitted: { label: 'Waiting for review', className: 'pill warn' },
  approved: { label: 'Approved', className: 'pill pos' },
  rejected: { label: 'Sent back', className: 'pill neg' },
  suspended: { label: 'On hold', className: 'pill neg' },
};

export const VEHICLE_PILL: Record<VehicleStatus, Pill> = {
  pending: { label: 'Waiting for review', className: 'pill warn' },
  approved: { label: 'Approved', className: 'pill pos' },
  rejected: { label: 'Sent back', className: 'pill neg' },
  suspended: { label: 'On hold', className: 'pill neg' },
};
