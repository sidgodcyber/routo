/**
 * Complaints from the apps (D84, D102): raising one about a booking, and the
 * person's own complaints with where each stands and the decision. Plain
 * functions over a supabase-js client, so the end-to-end tests run this code.
 */
import type { ComplaintCategory, ComplaintStatus } from '@routo/shared';
import type { RoutoClient } from './auth.ts';

export interface MyComplaint {
  id: string;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  created_at: string;
  /** The team replies by then (48 hours, D24). */
  respond_by: string;
  /** What staff decided, once it is closed. */
  resolution: string | null;
  resolved_at: string | null;
  booking_id: string | null;
  booking_code: string | null;
  trip_label: string | null;
  departure_at: string | null;
}

export async function raiseComplaint(client: RoutoClient, bookingId: string, category: ComplaintCategory, description: string): Promise<string> {
  const { data, error } = await client.rpc('complaint_raise', { p_booking_id: bookingId, p_category: category, p_description: description });
  if (error) throw error;
  return data;
}

export async function fetchMyComplaints(client: RoutoClient): Promise<MyComplaint[]> {
  const { data, error } = await client.rpc('my_complaints');
  if (error) throw error;
  return (data ?? []) as MyComplaint[];
}
