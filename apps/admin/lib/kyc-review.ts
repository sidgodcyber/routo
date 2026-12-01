/**
 * The KYC review queue: what the admin dashboard reads and the decisions it
 * makes. Plain functions over a supabase-js client signed in as the admin,
 * so row level security decides what they may see and do, and the database
 * writes each decision to audit_log (D54). The dashboard never holds the
 * service role key (D61). The end-to-end tests run this exact code
 * (e2e/partner-flow.test.ts).
 */
import {
  type ChecklistItem,
  type Database,
  KYC_BUCKET,
  type KycDocType,
  type KycDocument,
  type KycStatus,
  type VehicleStatus,
  kycChecklist,
} from '@routo/shared';
import { UnreadableFileError, checkFiles } from './file-check.ts';
import type { SupabaseClient } from '@supabase/supabase-js';

export type AdminClient = SupabaseClient<Database>;

const DOCUMENT_COLUMNS = 'id, doc_type, vehicle_id, storage_path, doc_number, expires_on, issued_on, status, review_note, created_at';

export interface QueueDriver {
  userId: string;
  name: string;
  phone: string | null;
  submittedAt: string | null;
  documents: ChecklistItem[];
}

export interface QueueVehicle {
  id: string;
  registration: string;
  model: string;
  driverId: string;
  driverName: string;
  driverStatus: KycStatus;
  createdAt: string;
  documents: ChecklistItem[];
}

export interface ReviewQueue {
  drivers: QueueDriver[];
  vehicles: QueueVehicle[];
}

/** Drivers who sent KYC for review, and vehicles waiting for review; oldest first. */
export async function fetchReviewQueue(client: AdminClient): Promise<ReviewQueue> {
  const [drivers, vehicles] = await Promise.all([
    client
      .from('drivers')
      .select('user_id, display_name, kyc_submitted_at, profiles!drivers_user_id_fkey(phone)')
      .eq('kyc_status', 'submitted')
      .order('kyc_submitted_at'),
    client
      .from('vehicles')
      .select('id, registration_number, make, model, created_at, drivers(user_id, display_name, kyc_status)')
      .eq('status', 'pending')
      .order('created_at'),
  ]);
  if (drivers.error) throw drivers.error;
  if (vehicles.error) throw vehicles.error;

  // Every document of everyone in the queue, in one read, for the checklist on each row.
  const driverIds = [...new Set([...drivers.data.map((d) => d.user_id), ...vehicles.data.map((v) => v.drivers.user_id)])];
  const documents = driverIds.length === 0
    ? { data: [] as (KycDocument & { driver_id: string })[], error: null }
    : await client.from('driver_documents').select(`driver_id, ${DOCUMENT_COLUMNS}`).in('driver_id', driverIds);
  if (documents.error) throw documents.error;
  const byDriver = new Map<string, KycDocument[]>();
  for (const { driver_id, ...d } of documents.data) {
    byDriver.set(driver_id, [...(byDriver.get(driver_id) ?? []), d]);
  }

  return {
    drivers: drivers.data.map((d) => ({
      userId: d.user_id,
      name: d.display_name,
      phone: d.profiles?.phone ?? null,
      submittedAt: d.kyc_submitted_at,
      documents: kycChecklist(byDriver.get(d.user_id) ?? []),
    })),
    vehicles: vehicles.data.map((v) => ({
      id: v.id,
      registration: v.registration_number,
      model: `${v.make} ${v.model}`,
      driverId: v.drivers.user_id,
      driverName: v.drivers.display_name,
      driverStatus: v.drivers.kyc_status,
      createdAt: v.created_at,
      documents: kycChecklist(byDriver.get(v.drivers.user_id) ?? [], { vehicleId: v.id }),
    })),
  };
}

export interface DriverReview {
  userId: string;
  name: string;
  phone: string | null;
  gender: string | null;
  status: KycStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  documents: KycDocument[];
  vehicles: { id: string; registration: string; model: string; status: VehicleStatus }[];
}

export async function fetchDriverReview(client: AdminClient, driverId: string): Promise<DriverReview | null> {
  const [driver, documents, vehicles] = await Promise.all([
    client
      .from('drivers')
      .select(
        'user_id, display_name, kyc_status, kyc_rejection_reason, kyc_submitted_at, kyc_reviewed_at, ' +
          'profiles!drivers_user_id_fkey(phone, gender)',
      )
      .eq('user_id', driverId)
      .maybeSingle(),
    client.from('driver_documents').select(DOCUMENT_COLUMNS).eq('driver_id', driverId).is('vehicle_id', null).order('created_at'),
    client.from('vehicles').select('id, registration_number, make, model, status').eq('driver_id', driverId).order('created_at'),
  ]);
  if (driver.error) throw driver.error;
  if (documents.error) throw documents.error;
  if (vehicles.error) throw vehicles.error;
  if (driver.data === null) return null;

  const d = driver.data as unknown as {
    user_id: string;
    display_name: string;
    kyc_status: KycStatus;
    kyc_rejection_reason: string | null;
    kyc_submitted_at: string | null;
    kyc_reviewed_at: string | null;
    profiles: { phone: string | null; gender: string | null } | null;
  };
  return {
    userId: d.user_id,
    name: d.display_name,
    phone: d.profiles?.phone ?? null,
    gender: d.profiles?.gender ?? null,
    status: d.kyc_status,
    rejectionReason: d.kyc_rejection_reason,
    submittedAt: d.kyc_submitted_at,
    reviewedAt: d.kyc_reviewed_at,
    documents: documents.data,
    vehicles: vehicles.data.map((v) => ({
      id: v.id,
      registration: v.registration_number,
      model: `${v.make} ${v.model}`,
      status: v.status,
    })),
  };
}

export interface VehicleReview {
  id: string;
  registration: string;
  make: string;
  model: string;
  color: string | null;
  year: number | null;
  hasAc: boolean;
  layoutName: string;
  passengerSeats: number;
  status: VehicleStatus;
  reviewNote: string | null;
  driver: { userId: string; name: string; status: KycStatus };
  documents: KycDocument[];
}

export async function fetchVehicleReview(client: AdminClient, vehicleId: string): Promise<VehicleReview | null> {
  const [vehicle, documents] = await Promise.all([
    client
      .from('vehicles')
      .select(
        'id, registration_number, make, model, color, year, has_ac, status, review_note, ' +
          'seat_layouts(name, passenger_seat_count), drivers(user_id, display_name, kyc_status)',
      )
      .eq('id', vehicleId)
      .maybeSingle(),
    client.from('driver_documents').select(DOCUMENT_COLUMNS).eq('vehicle_id', vehicleId).order('created_at'),
  ]);
  if (vehicle.error) throw vehicle.error;
  if (documents.error) throw documents.error;
  if (vehicle.data === null) return null;

  const v = vehicle.data as unknown as {
    id: string;
    registration_number: string;
    make: string;
    model: string;
    color: string | null;
    year: number | null;
    has_ac: boolean;
    status: VehicleStatus;
    review_note: string | null;
    seat_layouts: { name: string; passenger_seat_count: number };
    drivers: { user_id: string; display_name: string; kyc_status: KycStatus };
  };
  return {
    id: v.id,
    registration: v.registration_number,
    make: v.make,
    model: v.model,
    color: v.color,
    year: v.year,
    hasAc: v.has_ac,
    layoutName: v.seat_layouts.name,
    passengerSeats: v.seat_layouts.passenger_seat_count,
    status: v.status,
    reviewNote: v.review_note,
    driver: { userId: v.drivers.user_id, name: v.drivers.display_name, status: v.drivers.kyc_status },
    documents: documents.data,
  };
}

/** How long a link to a KYC file works. Short, because the files are identity documents. */
export const FILE_LINK_SECONDS = 300;

/** Short-lived links to the given files, keyed by path. */
export async function signedFileUrls(client: AdminClient, paths: readonly string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data, error } = await client.storage.from(KYC_BUCKET).createSignedUrls([...paths], FILE_LINK_SECONDS);
  if (error) throw error;
  const urls = new Map<string, string>();
  for (const item of data) {
    if (item.path !== null && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

export type Decision = { decision: 'approved' } | { decision: 'rejected'; note: string };

/** A reason is required to reject, so the driver knows what to fix. */
export function parseDecision(decision: string, note: string): Decision | { error: string } {
  if (decision === 'approved') return { decision: 'approved' };
  if (decision === 'rejected') {
    const trimmed = note.trim();
    if (trimmed.length < 5) return { error: 'Say what the driver needs to fix (at least 5 characters).' };
    if (trimmed.length > 300) return { error: 'Keep the reason under 300 characters.' };
    return { decision: 'rejected', note: trimmed };
  }
  return { error: 'Choose approve or reject.' };
}

async function updateOne(
  query: PromiseLike<{ error: unknown; count: number | null }>,
  what: string,
): Promise<void> {
  const { error, count } = await query;
  if (error) throw error;
  if (count === 0) throw new Error(`${what} was not found, or you are not allowed to review it.`);
}

/**
 * Approves or rejects one document. Approval first checks on the server that
 * the file really is a photo or PDF (D70), so a damaged file cannot be
 * approved even if the page's button were bypassed.
 */
export async function reviewDocument(client: AdminClient, documentId: string, d: Decision): Promise<void> {
  if (d.decision === 'approved') {
    const { data, error } = await client.from('driver_documents').select('storage_path').eq('id', documentId).maybeSingle();
    if (error) throw error;
    if (data === null) throw new Error('The document was not found, or you are not allowed to review it.');
    const urls = await signedFileUrls(client, [data.storage_path]);
    const check = (await checkFiles(urls, [data.storage_path])).get(data.storage_path)!;
    if (!check.readable) throw new UnreadableFileError(check);
  }
  await updateOne(
    client
      .from('driver_documents')
      .update({ status: d.decision, review_note: d.decision === 'rejected' ? d.note : null }, { count: 'exact' })
      .eq('id', documentId),
    'The document',
  );
}

/** The database refuses approval until the licence, police verification and photo are approved. */
export async function decideDriver(client: AdminClient, driverId: string, d: Decision): Promise<void> {
  await updateOne(
    client
      .from('drivers')
      .update(
        { kyc_status: d.decision, kyc_rejection_reason: d.decision === 'rejected' ? d.note : null },
        { count: 'exact' },
      )
      .eq('user_id', driverId),
    'The driver',
  );
}

/** The database refuses approval until the RC, permit and insurance are approved. */
export async function decideVehicle(client: AdminClient, vehicleId: string, d: Decision): Promise<void> {
  await updateOne(
    client
      .from('vehicles')
      .update({ status: d.decision, review_note: d.decision === 'rejected' ? d.note : null }, { count: 'exact' })
      .eq('id', vehicleId),
    'The vehicle',
  );
}

/** Words for an error the review calls throw, for the dashboard. */
export function reviewErrorMessage(error: unknown): string {
  const e = (typeof error === 'object' && error !== null ? error : {}) as { code?: unknown; message?: unknown };
  const message = typeof e.message === 'string' ? e.message : '';
  if (/cannot be approved; documents missing, unapproved or expired/.test(message)) {
    return 'Approve every required document first. Expired documents need a new upload from the driver.';
  }
  if (error instanceof UnreadableFileError) return error.message;
  if (e.code === '42501') return 'Your account is not allowed to do that.';
  if (/not found, or you are not allowed/.test(message)) return message;
  return 'That did not save. Reload the page and try again.';
}

export interface HistoryEntry {
  at: string;
  /** Who did it, in words: the driver themselves, or Routo staff. */
  who: 'Driver' | 'Routo staff' | 'System';
  what: string;
  note: string | null;
}

const HISTORY_WORDS: Record<string, string> = {
  'kyc.driver.submitted': 'Sent documents for review',
  'kyc.driver.approved': 'Driver approved',
  'kyc.driver.rejected': 'Driver sent back',
  'kyc.driver.suspended': 'Driver put on hold',
  'kyc.vehicle.pending': 'Vehicle back in review after a new upload',
  'kyc.vehicle.approved': 'Vehicle approved',
  'kyc.vehicle.rejected': 'Vehicle sent back',
  'kyc.vehicle.suspended': 'Vehicle put on hold',
  'kyc.document.approved': 'approved',
  'kyc.document.rejected': 'rejected',
  'kyc.document.pending': 'back to review',
};

/**
 * Every review step for a driver or a vehicle and its documents, newest first,
 * from audit_log, which the database writes on each change (D54). Reasons are
 * kept apart in review_notes, so a deletion request can erase them (D62).
 */
export async function fetchHistory(
  client: AdminClient,
  subject: { entity: 'drivers' | 'vehicles'; id: string; driverId: string },
  documents: readonly KycDocument[],
): Promise<HistoryEntry[]> {
  const docLabel = new Map(documents.map((d) => [d.id, d.doc_type]));
  const ids = [...docLabel.keys()];
  const filter =
    ids.length === 0
      ? `and(entity.eq.${subject.entity},entity_id.eq.${subject.id})`
      : `and(entity.eq.${subject.entity},entity_id.eq.${subject.id}),and(entity.eq.driver_documents,entity_id.in.(${ids.join(',')}))`;
  const { data, error } = await client
    .from('audit_log')
    .select('actor_id, action, entity_id, created_at, review_notes(note)')
    .or(filter)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw error;

  return data.map((row) => {
    const docType = row.entity_id === null ? undefined : docLabel.get(row.entity_id);
    const words = HISTORY_WORDS[row.action] ?? row.action;
    return {
      at: row.created_at,
      who: row.actor_id === null ? 'System' : row.actor_id === subject.driverId ? 'Driver' : 'Routo staff',
      what: docType === undefined ? words : `${DOC_LABEL[docType]} ${words}`,
      note: row.review_notes?.note ?? null,
    };
  });
}

const DOC_LABEL: Record<KycDocType, string> = {
  driving_licence: 'Driving licence',
  police_verification: 'Police verification',
  photo: 'Photo',
  vehicle_rc: 'RC',
  permit: 'Permit',
  insurance: 'Insurance',
};

export interface RecentDecision {
  at: string;
  kind: 'driver' | 'vehicle';
  id: string;
  /** The driver's name, or the vehicle's registration number. */
  name: string;
  decision: 'approved' | 'rejected' | 'suspended';
  note: string | null;
}

/** How old a police certificate may be before the review page flags it (D68). */
export async function fetchPoliceMaxAgeMonths(client: AdminClient): Promise<number> {
  const { data, error } = await client.from('platform_settings').select('police_verification_max_age_months').single();
  if (error) throw error;
  return data.police_verification_max_age_months;
}

/** The latest decisions on drivers, or on vehicles, so a reviewer sees what colleagues just did. */
export async function fetchRecentDecisions(client: AdminClient, kind: RecentDecision['kind'], limit = 6): Promise<RecentDecision[]> {
  const { data, error } = await client
    .from('audit_log')
    .select('action, entity_id, created_at, review_notes(note)')
    .in('action', [`kyc.${kind}.approved`, `kyc.${kind}.rejected`, `kyc.${kind}.suspended`])
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;

  const ids = (kind: string) => data.filter((r) => r.action.startsWith(`kyc.${kind}.`) && r.entity_id !== null).map((r) => r.entity_id!);
  const [drivers, vehicles] = await Promise.all([
    ids('driver').length === 0 ? { data: [], error: null } : client.from('drivers').select('user_id, display_name').in('user_id', ids('driver')),
    ids('vehicle').length === 0 ? { data: [], error: null } : client.from('vehicles').select('id, registration_number').in('id', ids('vehicle')),
  ]);
  if (drivers.error) throw drivers.error;
  if (vehicles.error) throw vehicles.error;
  const names = new Map<string, string>([
    ...drivers.data.map((d): [string, string] => [d.user_id, d.display_name]),
    ...vehicles.data.map((v): [string, string] => [v.id, v.registration_number]),
  ]);

  // Rows whose driver or vehicle has since been deleted are left out.
  return data.flatMap((r) => {
    const name = r.entity_id === null ? undefined : names.get(r.entity_id);
    if (name === undefined || r.entity_id === null) return [];
    const [, kind, decision] = r.action.split('.') as [string, 'driver' | 'vehicle', RecentDecision['decision']];
    return [{ at: r.created_at, kind, id: r.entity_id, name, decision, note: r.review_notes?.note ?? null }];
  });
}
