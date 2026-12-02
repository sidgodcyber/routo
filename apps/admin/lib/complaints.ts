/**
 * Complaints for the dashboard (D24, D84). Runs as the signed-in admin: the
 * database lists them only for admins and lets only admins change them. Each
 * status change is logged by the database itself.
 */
import { z } from 'zod';
import type { AdminClient } from './kyc-review.ts';

export const CATEGORY_LABEL = {
  driver_behaviour: 'Driver behaviour',
  vehicle_condition: 'Vehicle condition',
  safety: 'Safety',
  payment_or_refund: 'Payment or refund',
  delay_or_no_show: 'Delay or no-show',
  passenger_behaviour: 'Passenger behaviour',
  other: 'Something else',
} as const;

export type ComplaintCategory = keyof typeof CATEGORY_LABEL;
export type ComplaintStatus = 'open' | 'in_review' | 'resolved' | 'rejected';

export const STATUS_PILL: Record<ComplaintStatus, { label: string; className: string }> = {
  open: { label: 'Not taken', className: 'pill warn' },
  in_review: { label: 'Being handled', className: 'pill' },
  resolved: { label: 'Resolved', className: 'pill pos' },
  rejected: { label: 'Closed, not upheld', className: 'pill' },
};

export interface QueuedComplaint {
  id: string;
  category: ComplaintCategory;
  status: ComplaintStatus;
  respondBy: string;
  createdAt: string;
  resolvedAt: string | null;
  raisedByName: string | null;
  raisedByPhone: string | null;
  raisedByDriver: boolean;
  bookingCode: string | null;
  tripLabel: string | null;
  assignedToName: string | null;
  summary: string;
}

export async function fetchComplaintQueue(client: AdminClient, closed: boolean): Promise<QueuedComplaint[]> {
  const { data, error } = await client.rpc('complaint_queue', { p_closed: closed });
  if (error) throw error;
  return (data ?? []).map((c) => ({
    id: c.id,
    category: c.category,
    status: c.status,
    respondBy: c.respond_by,
    createdAt: c.created_at,
    resolvedAt: c.resolved_at,
    raisedByName: c.raised_by_name,
    raisedByPhone: c.raised_by_phone,
    raisedByDriver: c.raised_by_driver,
    bookingCode: c.booking_code,
    tripLabel: c.trip_label,
    assignedToName: c.assigned_to_name,
    summary: c.summary,
  }));
}

const statusSchema = z.enum(['open', 'in_review', 'resolved', 'rejected']);
const categorySchema = z.enum(Object.keys(CATEGORY_LABEL) as [ComplaintCategory, ...ComplaintCategory[]]);

const detailSchema = z.object({
  id: z.string(),
  category: categorySchema,
  status: statusSchema,
  description: z.string(),
  respond_by: z.string(),
  first_response_at: z.string().nullable(),
  created_at: z.string(),
  resolved_at: z.string().nullable(),
  resolution: z.string().nullable(),
  assigned_to: z.string().nullable(),
  assigned_to_name: z.string().nullable(),
  raised_by: z.string(),
  raised_by_name: z.string().nullable(),
  raised_by_phone: z.string().nullable(),
  booking_id: z.string().nullable(),
  booking_code: z.string().nullable(),
  trip_id: z.string().nullable(),
  trip_label: z.string().nullable(),
  trip_departure_at: z.string().nullable(),
  driver_id: z.string().nullable(),
  driver_name: z.string().nullable(),
  driver_phone: z.string().nullable(),
  raised_by_driver: z.boolean().nullable(),
  events: z.array(
    z.object({
      at: z.string(),
      from_status: statusSchema.nullable(),
      to_status: statusSchema.nullable(),
      note: z.string().nullable(),
      who: z.string(),
    }),
  ),
});

export type ComplaintDetail = z.infer<typeof detailSchema>;

export async function fetchComplaint(client: AdminClient, id: string): Promise<ComplaintDetail | null> {
  const { data, error } = await client.rpc('complaint_detail', { p_id: id });
  if (error) throw error;
  return data === null ? null : detailSchema.parse(data);
}

/** "I'll handle it": the complaint is someone's, and its first response is recorded. */
export async function takeComplaint(client: AdminClient, id: string, adminId: string): Promise<void> {
  const { data, error } = await client
    .from('complaints')
    .update({ status: 'in_review', assigned_to: adminId })
    .eq('id', id)
    .in('status', ['open', 'in_review'])
    .select('id');
  if (error) throw error;
  if (data.length === 0) throw Object.assign(new Error('closed'), { code: 'RT001', message: 'This complaint is already closed.' });
}

/** A note on what was done, for colleagues; the person does not see it. */
export async function addComplaintNote(client: AdminClient, id: string, adminId: string, note: string): Promise<void> {
  const { error } = await client.from('complaint_events').insert({ complaint_id: id, actor_id: adminId, note });
  if (error) throw error;
}

export async function closeComplaint(client: AdminClient, id: string, adminId: string, outcome: 'resolved' | 'rejected', resolution: string): Promise<void> {
  const { data, error } = await client
    .from('complaints')
    .update({ status: outcome, resolution, assigned_to: adminId })
    .eq('id', id)
    .in('status', ['open', 'in_review'])
    .select('id');
  if (error) throw error;
  if (data.length === 0) throw Object.assign(new Error('closed'), { code: 'RT001', message: 'This complaint is already closed.' });
}

export async function logComplaint(
  client: AdminClient,
  input: { phone: string; bookingCode: string; category: ComplaintCategory; description: string },
): Promise<string> {
  const { data, error } = await client.rpc('complaint_log', {
    p_phone: input.phone,
    p_booking_code: input.bookingCode,
    p_category: input.category,
    p_description: input.description,
  });
  if (error) throw error;
  return data;
}

/** "Due in 5 h", "3 h late": how a deadline stands now. */
export function deadline(respondBy: string, now: Date = new Date()): { text: string; late: boolean; soon: boolean } {
  const minutes = Math.round((new Date(respondBy).getTime() - now.getTime()) / 60_000);
  const span = (m: number) => (m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} days`);
  if (minutes < 0) return { text: `${span(-minutes)} late`, late: true, soon: false };
  return { text: `Due in ${span(minutes)}`, late: false, soon: minutes <= 6 * 60 };
}
