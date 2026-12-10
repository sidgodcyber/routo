/**
 * Complaints as people see them in the apps (D24, D84, D102): the kinds each
 * side can choose, where a complaint stands, and checking what was written.
 * The dashboard uses the same words for the kinds.
 */
import type { ComplaintStatus } from './enums.ts';

export const COMPLAINT_CATEGORY_LABEL = {
  driver_behaviour: 'Driver behaviour',
  vehicle_condition: 'Vehicle condition',
  safety: 'Safety',
  payment_or_refund: 'Payment or refund',
  delay_or_no_show: 'Delay or no-show',
  passenger_behaviour: 'Passenger behaviour',
  other: 'Something else',
} as const;

export type ComplaintCategory = keyof typeof COMPLAINT_CATEGORY_LABEL;

/** What a passenger can complain about, most common first. */
export const PASSENGER_COMPLAINT_CATEGORIES: readonly ComplaintCategory[] = [
  'delay_or_no_show',
  'driver_behaviour',
  'vehicle_condition',
  'payment_or_refund',
  'safety',
  'other',
];

/** What a driver can complain about. */
export const DRIVER_COMPLAINT_CATEGORIES: readonly ComplaintCategory[] = ['passenger_behaviour', 'delay_or_no_show', 'payment_or_refund', 'safety', 'other'];

/** Where a complaint stands, in the words the person sees. */
export const COMPLAINT_STATUS_LABEL: Record<ComplaintStatus, string> = {
  open: 'Received',
  in_review: 'Being looked into',
  resolved: 'Resolved',
  rejected: 'Closed',
};

export const COMPLAINT_MIN_LENGTH = 10;
export const COMPLAINT_MAX_LENGTH = 2000;

export interface ComplaintFormErrors {
  category?: string;
  description?: string;
}

/** Checks the form before it is sent; the database checks the same again. */
export function checkComplaint(category: ComplaintCategory | undefined, description: string): ComplaintFormErrors {
  const errors: ComplaintFormErrors = {};
  if (category === undefined) errors.category = 'Choose what it is about.';
  const text = description.trim();
  if (text.length < COMPLAINT_MIN_LENGTH) errors.description = 'Tell us what happened (at least 10 characters).';
  else if (text.length > COMPLAINT_MAX_LENGTH) errors.description = 'Keep it to 2,000 characters.';
  return errors;
}

/** Safety comes first: an emergency is not a complaint. */
export function isUrgentCategory(category: ComplaintCategory | undefined): boolean {
  return category === 'safety';
}
