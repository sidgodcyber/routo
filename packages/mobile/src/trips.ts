/**
 * The trip itself (Phase 6): the passenger list, starting with a selfie,
 * location while it runs, ending it; and for passengers, following the car,
 * a family link and SOS. Plain functions over a supabase-js client, so the
 * end-to-end tests run this exact code (D77 to D81).
 */
import { type KycFileType, formatDayLabel, indiaDate, indiaTime, sniffKycFileType } from '@routo/shared';
import type { RoutoClient } from './auth.ts';
import { KycFileError } from './partner.ts';

export const SELFIE_BUCKET = 'trip-selfies';

export interface ManifestPassenger {
  seat_no: number;
  seat_code: string;
  passenger_name: string;
  passenger_gender: string;
  women_only_adjacent: boolean;
  pickup_hub: string;
  pickup_at: string;
  drop_hub: string;
  drop_at: string;
  booking_code: string;
}

export interface Manifest {
  /** Frozen once bookings close (rule 4); a preview of paid seats before. */
  final: boolean;
  generated_at: string | null;
  booking_closes_at: string;
  passengers: ManifestPassenger[];
}

async function rpc<T>(client: RoutoClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn as never, args as never);
  if (error) throw error;
  return data as T;
}

export function fetchManifest(client: RoutoClient, tripId: string): Promise<Manifest> {
  return rpc(client, 'trip_manifest', { p_trip_id: tripId });
}

/** Uploads the start-of-trip selfie to the driver's own folder, after checking it really is a photo. */
export async function uploadSelfie(
  client: RoutoClient,
  driverId: string,
  tripId: string,
  body: ArrayBuffer | Uint8Array,
): Promise<string> {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  const type = sniffKycFileType(bytes);
  if (type === null || type === 'application/pdf') throw new KycFileError();
  const ext: Record<Exclude<KycFileType, 'application/pdf'>, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const path = `${driverId}/${tripId}-${Date.now().toString(36)}.${ext[type]}`;
  const { error } = await client.storage.from(SELFIE_BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  if (error) throw error;
  return path;
}

export function startTrip(client: RoutoClient, tripId: string, selfiePath: string): Promise<void> {
  return rpc(client, 'trip_start', { p_trip_id: tripId, p_selfie_path: selfiePath });
}

export function endTrip(client: RoutoClient, tripId: string): Promise<void> {
  return rpc(client, 'trip_end', { p_trip_id: tripId });
}

export interface LocationPoint {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  speed_mps: number | null;
  heading: number | null;
  recorded_at: string;
}

/** A location as expo-location reports it, in the shape the database takes. */
export function toPoint(location: {
  coords: { latitude: number; longitude: number; accuracy?: number | null; speed?: number | null; heading?: number | null };
  timestamp: number;
}): LocationPoint {
  const positive = (n: number | null | undefined) => (n === null || n === undefined || n < 0 ? null : n);
  return {
    lat: location.coords.latitude,
    lng: location.coords.longitude,
    accuracy_m: positive(location.coords.accuracy),
    speed_mps: positive(location.coords.speed),
    heading: positive(location.coords.heading),
    recorded_at: new Date(location.timestamp).toISOString(),
  };
}

/** Sends a batch of points; returns how many were kept. */
export function sendLocations(client: RoutoClient, tripId: string, points: readonly LocationPoint[]): Promise<number> {
  return rpc(client, 'trip_locations_add', { p_trip_id: tripId, p_points: points });
}

export interface TripLive {
  status: 'scheduled' | 'booking_closed' | 'in_progress' | 'completed' | 'cancelled' | 'draft';
  started_at: string | null;
  ended_at: string | null;
  position: { lat: number; lng: number; recorded_at: string; speed_mps: number | null; heading: number | null } | null;
  /** [lat, lng] pairs, oldest first. */
  trail: [number, number][];
}

export function fetchTripLive(client: RoutoClient, tripId: string): Promise<TripLive> {
  return rpc(client, 'trip_live', { p_trip_id: tripId });
}

/** A link for family (or reuses the one already made); works until a day after departure. */
export async function createShareLink(client: RoutoClient, bookingId: string): Promise<{ token: string; expiresAt: string }> {
  const rows = await rpc<{ token: string; expires_at: string }[]>(client, 'share_link_create', { p_booking_id: bookingId });
  return { token: rows[0]!.token, expiresAt: rows[0]!.expires_at };
}

export function revokeShareLink(client: RoutoClient, bookingId: string): Promise<void> {
  return rpc(client, 'share_link_revoke', { p_booking_id: bookingId });
}

/**
 * Where the family page is. Configured with EXPO_PUBLIC_TRACKING_URL; locally
 * it defaults to the dashboard on the same computer as Supabase (port 3000).
 */
export function trackingUrl(token: string, { trackingBase, supabaseUrl }: { trackingBase?: string | undefined; supabaseUrl: string }): string {
  const base = trackingBase?.trim() || `${new URL(supabaseUrl).protocol}//${new URL(supabaseUrl).hostname}:3000/track`;
  return `${base.replace(/\/+$/, '')}/${token}`;
}

export function raiseSos(
  client: RoutoClient,
  input: { bookingId: string | null; lat: number | null; lng: number | null; message?: string },
): Promise<string> {
  return rpc(client, 'sos_raise', { p_booking_id: input.bookingId, p_lat: input.lat, p_lng: input.lng, p_message: input.message ?? null });
}

/** Numbers to call in India, shown with every SOS. */
export const EMERGENCY_NUMBERS: readonly { number: string; label: string }[] = [
  { number: '112', label: 'Emergency (police, fire, ambulance)' },
  { number: '1091', label: 'Women helpline' },
  { number: '108', label: 'Ambulance' },
  { number: '100', label: 'Police' },
];

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The passenger list as a printable page, for expo-print to turn into a PDF (rule 4). */
export function manifestHtml(manifest: Manifest, trip: { route: string; departureAt: string; vehicle: string }): string {
  const day = formatDayLabel(indiaDate(new Date(trip.departureAt)));
  const rows = manifest.passengers
    .map(
      (p) => `<tr><td>${escapeHtml(p.seat_code)}</td><td>${escapeHtml(p.passenger_name)}</td>` +
        `<td>${escapeHtml(p.pickup_hub)}<br><small>${indiaTime(new Date(p.pickup_at))}</small></td>` +
        `<td>${escapeHtml(p.drop_hub)}<br><small>${indiaTime(new Date(p.drop_at))}</small></td><td>${escapeHtml(p.booking_code)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:sans-serif;color:#14201C;margin:32px}h1{font-size:20px;margin:0}p{margin:4px 0 16px;color:#5B6B66}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:8px;border-bottom:1px solid #DCE3E0;vertical-align:top}
th{font-size:12px;color:#5B6B66}small{color:#5B6B66}</style></head><body>
<h1>Passenger list: ${escapeHtml(trip.route)}</h1>
<p>${escapeHtml(day)}, ${indiaTime(new Date(trip.departureAt))} · ${escapeHtml(trip.vehicle)} · ${manifest.passengers.length} ${manifest.passengers.length === 1 ? 'passenger' : 'passengers'}${manifest.final ? '' : ' · not final until bookings close'}</p>
<table><thead><tr><th>Seat</th><th>Passenger</th><th>Gets on</th><th>Gets off</th><th>Booking</th></tr></thead><tbody>${rows}</tbody></table>
</body></html>`;
}
