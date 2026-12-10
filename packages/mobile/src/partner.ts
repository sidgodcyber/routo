/**
 * What Routo Partner reads and writes for KYC, vehicles and trips. Plain
 * functions over a supabase-js client, with no React Native, so the
 * end-to-end tests run this exact code against the local stack
 * (e2e/partner-flow.test.ts). Every call runs as the signed-in driver, under
 * row level security; nothing here can do more than the driver may.
 */
import {
  type CreateTripArgs,
  type DocumentForm,
  KYC_BUCKET,
  type KycDocType,
  type KycDocument,
  type KycFileType,
  type KycStatus,
  type LayoutSeat,
  type PlatformSettings,
  type TripStatus,
  type VehicleForm,
  type VehicleStatus,
  kycFilePath,
  platformSettingsFromRow,
  sniffKycFileType,
} from '@routo/shared';
import type { RoutoClient } from './auth.ts';

export interface DriverRecord {
  user_id: string;
  display_name: string;
  kyc_status: KycStatus;
  kyc_rejection_reason: string | null;
  kyc_submitted_at: string | null;
  /** From passengers' ratings (D101); shown once there are enough. */
  rating_avg: number | null;
  rating_count: number;
}

export interface VehicleRecord {
  id: string;
  registration_number: string;
  make: string;
  model: string;
  color: string | null;
  year: number | null;
  has_ac: boolean;
  status: VehicleStatus;
  review_note: string | null;
  layout: { code: string; name: string; passengerSeats: number; seats: LayoutSeat[] };
}

export interface PartnerData {
  /** Null until the person starts KYC. */
  driver: DriverRecord | null;
  documents: KycDocument[];
  vehicles: VehicleRecord[];
}

const DOCUMENT_COLUMNS = 'id, doc_type, vehicle_id, storage_path, doc_number, expires_on, issued_on, status, review_note, created_at';

/** Everything the KYC and vehicle screens show, in one go. */
export async function fetchPartnerData(client: RoutoClient, userId: string): Promise<PartnerData> {
  const [driver, documents, vehicles] = await Promise.all([
    client
      .from('drivers')
      .select('user_id, display_name, kyc_status, kyc_rejection_reason, kyc_submitted_at, rating_avg, rating_count')
      .eq('user_id', userId)
      .maybeSingle(),
    client.from('driver_documents').select(DOCUMENT_COLUMNS).eq('driver_id', userId).order('created_at'),
    client
      .from('vehicles')
      .select(
        'id, registration_number, make, model, color, year, has_ac, status, review_note, ' +
          'seat_layouts(code, name, passenger_seat_count, seat_layout_seats(seat_no, seat_code, seat_class))',
      )
      .eq('driver_id', userId)
      .order('created_at'),
  ]);
  if (driver.error) throw driver.error;
  if (documents.error) throw documents.error;
  if (vehicles.error) throw vehicles.error;

  return {
    driver: driver.data,
    documents: documents.data,
    vehicles: (vehicles.data as unknown as VehicleRow[]).map(toVehicleRecord),
  };
}

interface VehicleRow extends Omit<VehicleRecord, 'layout'> {
  seat_layouts: {
    code: string;
    name: string;
    passenger_seat_count: number;
    seat_layout_seats: (LayoutSeat & { seat_no: number })[];
  };
}

function toVehicleRecord({ seat_layouts: layout, ...vehicle }: VehicleRow): VehicleRecord {
  return {
    ...vehicle,
    layout: {
      code: layout.code,
      name: layout.name,
      passengerSeats: layout.passenger_seat_count,
      seats: [...layout.seat_layout_seats]
        .sort((a, b) => a.seat_no - b.seat_no)
        .map(({ seat_code, seat_class }) => ({ seat_code, seat_class })),
    },
  };
}

/** Starting KYC makes the person a driver (D18). Their profile name is shown to passengers. */
export async function startKyc(client: RoutoClient, userId: string, displayName: string): Promise<void> {
  const { error } = await client.from('drivers').insert({ user_id: userId, display_name: displayName });
  if (error) throw error;
}

/** Sends KYC for review. The database refuses until the three documents are uploaded. */
export async function submitKyc(client: RoutoClient, userId: string): Promise<void> {
  const { error } = await client.from('drivers').update({ kyc_status: 'submitted' }).eq('user_id', userId);
  if (error) throw error;
}

/**
 * The file to upload is not a readable photo or PDF. Carries SQLSTATE-style
 * code RT001, so friendlyError() shows its message as it is.
 */
export class KycFileError extends Error {
  readonly code = 'RT001';
  constructor() {
    super('That photo could not be read. Take it again.');
    this.name = 'KycFileError';
  }
}

export interface KycUpload {
  userId: string;
  docType: KycDocType;
  /** Null for the driver's own documents. */
  vehicleId: string | null;
  /** A fresh name for the file, such as newKycFileId(). */
  fileId: string;
  file: { body: ArrayBuffer | Uint8Array; contentType: KycFileType };
  form: DocumentForm;
}

/**
 * Uploads the file to the driver's folder, then records it as a document
 * waiting for review. If recording fails, the file is removed again so
 * nothing is left behind. Refuses a file whose bytes are not the photo or PDF
 * it claims to be, before anything is sent: Storage checks only the label.
 */
export async function uploadKycDocument(client: RoutoClient, upload: KycUpload): Promise<KycDocument> {
  const bytes = upload.file.body instanceof Uint8Array ? upload.file.body : new Uint8Array(upload.file.body);
  if (sniffKycFileType(bytes) !== upload.file.contentType) throw new KycFileError();
  const path = kycFilePath(upload.userId, upload.fileId, upload.file.contentType);
  const stored = await client.storage
    .from(KYC_BUCKET)
    .upload(path, upload.file.body, { contentType: upload.file.contentType, upsert: false });
  if (stored.error) throw stored.error;

  const { data, error } = await client
    .from('driver_documents')
    .insert({
      driver_id: upload.userId,
      vehicle_id: upload.vehicleId,
      doc_type: upload.docType,
      storage_path: path,
      doc_number: upload.form.docNumber,
      expires_on: upload.form.expiresOn,
      issued_on: upload.form.issuedOn,
    })
    .select(DOCUMENT_COLUMNS)
    .single();
  if (error) {
    await client.storage.from(KYC_BUCKET).remove([path]);
    throw error;
  }
  return data;
}

/** A link to one of the driver's own files that works for a few minutes. */
export async function kycFileUrl(client: RoutoClient, path: string, seconds = 300): Promise<string> {
  const { data, error } = await client.storage.from(KYC_BUCKET).createSignedUrl(path, seconds);
  if (error) throw error;
  return data.signedUrl;
}

/** Adds a vehicle, which waits for review until its documents are approved. */
export async function addVehicle(client: RoutoClient, userId: string, form: VehicleForm): Promise<string> {
  const layout = await client.from('seat_layouts').select('id').eq('code', form.layout_code).single();
  if (layout.error) throw layout.error;
  const { layout_code: _code, ...columns } = form;
  const { data, error } = await client
    .from('vehicles')
    .insert({ ...columns, driver_id: userId, layout_id: layout.data.id })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------

export interface RouteHub {
  hubId: string;
  name: string;
  kind: 'pickup' | 'drop';
  seq: number;
  offsetMinutes: number;
}

export interface RouteOption {
  id: string;
  origin: string;
  destination: string;
  distanceKm: number;
  typicalMinutes: number;
  /** The regular fare a return deal is compared with; null means no deals on this route yet (D15). */
  referenceFarePaise: number | null;
  hubs: RouteHub[];
}

export interface TripFormData {
  routes: RouteOption[];
  settings: PlatformSettings;
}

interface RouteRow {
  id: string;
  distance_km: number;
  typical_duration_min: number;
  reference_seat_fare_paise: number | null;
  origin: { name: string };
  dest: { name: string };
  route_hubs: { kind: 'pickup' | 'drop'; seq: number; offset_minutes: number; hubs: { id: string; name: string; is_active: boolean } }[];
}

/** The open routes with their hubs, and the settings the form needs (cutoff, GST, commission). */
export async function fetchTripFormData(client: RoutoClient): Promise<TripFormData> {
  const [routes, settings] = await Promise.all([
    client
      .from('routes')
      .select(
        'id, distance_km, typical_duration_min, reference_seat_fare_paise, ' +
          'origin:cities!routes_origin_city_id_fkey(name), dest:cities!routes_dest_city_id_fkey(name), ' +
          'route_hubs(kind, seq, offset_minutes, hubs(id, name, is_active))',
      )
      .eq('is_active', true),
    client.from('platform_settings').select('*').single(),
  ]);
  if (routes.error) throw routes.error;
  if (settings.error) throw settings.error;

  const options = (routes.data as unknown as RouteRow[]).map((r) => ({
    id: r.id,
    origin: r.origin.name,
    destination: r.dest.name,
    distanceKm: r.distance_km,
    typicalMinutes: r.typical_duration_min,
    referenceFarePaise: r.reference_seat_fare_paise,
    hubs: r.route_hubs
      // A hub staff closed takes no new trips (D85), so it is not offered.
      .filter((h) => h.hubs.is_active)
      .map((h) => ({ hubId: h.hubs.id, name: h.hubs.name, kind: h.kind, seq: h.seq, offsetMinutes: h.offset_minutes }))
      .sort((a, b) => (a.kind === b.kind ? a.seq - b.seq : a.kind === 'pickup' ? -1 : 1)),
  }));
  options.sort((a, b) => `${a.origin} ${a.destination}`.localeCompare(`${b.origin} ${b.destination}`));
  return { routes: options, settings: platformSettingsFromRow(settings.data) };
}

/** Creates the trip, its stops and its seat prices in one transaction; publishes it unless `publish` is false. */
export async function createTrip(client: RoutoClient, args: CreateTripArgs, publish: boolean): Promise<string> {
  const { data, error } = await client.rpc('create_trip', { ...args, p_publish: publish });
  if (error) throw error;
  return data;
}

export async function publishTrip(client: RoutoClient, tripId: string): Promise<void> {
  const { error } = await client.rpc('publish_trip', { p_trip_id: tripId });
  if (error) throw error;
}

/** Deletes one of the driver's drafts. Published trips are cancelled instead (Phase 5). */
export async function deleteDraftTrip(client: RoutoClient, tripId: string): Promise<void> {
  const { error, count } = await client.from('trips').delete({ count: 'exact' }).eq('id', tripId).eq('status', 'draft');
  if (error) throw error;
  if (count === 0) throw new Error('This trip is no longer a draft.');
}

export interface TripSummary {
  id: string;
  status: TripStatus;
  departureAt: string;
  origin: string;
  destination: string;
  vehicle: string;
  basePricePaise: number | null;
  isReturnDeal: boolean;
}

interface TripRow {
  id: string;
  status: TripStatus;
  departure_at: string;
  base_seat_price_paise: number | null;
  is_return_deal: boolean;
  routes: { origin: { name: string }; dest: { name: string } };
  vehicles: { registration_number: string; model: string };
}

const TRIP_COLUMNS =
  'id, status, departure_at, base_seat_price_paise, is_return_deal, ' +
  'routes(origin:cities!routes_origin_city_id_fkey(name), dest:cities!routes_dest_city_id_fkey(name)), ' +
  'vehicles(registration_number, model)';

function toSummary(r: TripRow): TripSummary {
  return {
    id: r.id,
    status: r.status,
    departureAt: r.departure_at,
    origin: r.routes.origin.name,
    destination: r.routes.dest.name,
    vehicle: `${r.vehicles.model} · ${r.vehicles.registration_number}`,
    basePricePaise: r.base_seat_price_paise,
    isReturnDeal: r.is_return_deal,
  };
}

/** The driver's trips that have not finished yet, soonest first. */
export async function fetchMyTrips(client: RoutoClient, userId: string): Promise<TripSummary[]> {
  const { data, error } = await client
    .from('trips')
    .select(TRIP_COLUMNS)
    .eq('driver_id', userId)
    .in('status', ['draft', 'scheduled', 'booking_closed', 'in_progress'])
    .order('departure_at');
  if (error) throw error;
  return (data as unknown as TripRow[]).map(toSummary);
}

export interface TripDetail extends TripSummary {
  bookingClosesAt: string;
  comparePaise: number | null;
  stops: { hubId: string; name: string; kind: 'pickup' | 'drop'; seq: number; scheduledAt: string }[];
  seats: { code: string; seatClass: LayoutSeat['seat_class']; pricePaise: number; status: string }[];
}

export async function fetchTrip(client: RoutoClient, tripId: string): Promise<TripDetail> {
  const [trip, stops, seats, hubs] = await Promise.all([
    client.from('trips').select(`${TRIP_COLUMNS}, booking_closes_at, compare_at_fare_paise`).eq('id', tripId).single(),
    client.from('trip_stops').select('hub_id, kind, seq, scheduled_at').eq('trip_id', tripId),
    client.from('trip_seats').select('seat_no, seat_code, seat_class, price_paise, status').eq('trip_id', tripId).order('seat_no'),
    client.from('hubs').select('id, name'),
  ]);
  if (trip.error) throw trip.error;
  if (stops.error) throw stops.error;
  if (seats.error) throw seats.error;
  if (hubs.error) throw hubs.error;

  const hubName = new Map(hubs.data.map((h) => [h.id, h.name]));
  const row = trip.data as unknown as TripRow & { booking_closes_at: string; compare_at_fare_paise: number | null };
  return {
    ...toSummary(row),
    bookingClosesAt: row.booking_closes_at,
    comparePaise: row.compare_at_fare_paise,
    stops: stops.data
      .map((s) => ({ hubId: s.hub_id, name: hubName.get(s.hub_id) ?? 'Hub', kind: s.kind, seq: s.seq, scheduledAt: s.scheduled_at }))
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    seats: seats.data.map((s) => ({ code: s.seat_code, seatClass: s.seat_class, pricePaise: s.price_paise, status: s.status })),
  };
}
