/**
 * Cities, hubs and routes (rule 3, D85). Pickups and drops happen only at the
 * hubs staff put on a route here. Runs as the signed-in admin; the database
 * checks every change and writes it to the audit log.
 */
import { formatINR } from '@routo/shared';
import type { AdminClient } from './kyc-review.ts';

export interface City {
  id: string;
  name: string;
  state: string;
}

export interface Hub {
  id: string;
  name: string;
  cityId: string;
  cityName: string;
  address: string | null;
  landmark: string | null;
  lat: number;
  lng: number;
  isActive: boolean;
  upcomingTrips: number;
  routes: number;
}

export interface RouteStop {
  hubId: string;
  name: string;
  kind: 'pickup' | 'drop';
  seq: number;
  offsetMinutes: number;
  isActive: boolean;
}

export interface Route {
  id: string;
  origin: string;
  destination: string;
  distanceKm: number;
  typicalMinutes: number;
  referenceFarePaise: number | null;
  isActive: boolean;
  stops: RouteStop[];
}

export async function fetchCities(client: AdminClient): Promise<City[]> {
  const { data, error } = await client.from('cities').select('id, name, state').order('name');
  if (error) throw error;
  return data;
}

export async function fetchHubs(client: AdminClient): Promise<Hub[]> {
  const { data, error } = await client.rpc('hub_list');
  if (error) throw error;
  return (data ?? []).map((h) => ({
    id: h.id,
    name: h.name,
    cityId: h.city_id,
    cityName: h.city_name,
    address: h.address,
    landmark: h.landmark,
    lat: h.lat,
    lng: h.lng,
    isActive: h.is_active,
    upcomingTrips: h.upcoming_trips,
    routes: h.routes,
  }));
}

interface RouteRow {
  id: string;
  distance_km: number;
  typical_duration_min: number;
  reference_seat_fare_paise: number | null;
  is_active: boolean;
  origin: { name: string };
  dest: { name: string };
  route_hubs: { kind: 'pickup' | 'drop'; seq: number; offset_minutes: number; hubs: { id: string; name: string; is_active: boolean } }[];
}

export async function fetchRoutes(client: AdminClient): Promise<Route[]> {
  const { data, error } = await client
    .from('routes')
    .select(
      'id, distance_km, typical_duration_min, reference_seat_fare_paise, is_active, ' +
        'origin:cities!routes_origin_city_id_fkey(name), dest:cities!routes_dest_city_id_fkey(name), ' +
        'route_hubs(kind, seq, offset_minutes, hubs(id, name, is_active))',
    );
  if (error) throw error;
  return (data as unknown as RouteRow[])
    .map((r) => ({
      id: r.id,
      origin: r.origin.name,
      destination: r.dest.name,
      distanceKm: r.distance_km,
      typicalMinutes: r.typical_duration_min,
      referenceFarePaise: r.reference_seat_fare_paise,
      isActive: r.is_active,
      stops: r.route_hubs
        .map((h) => ({ hubId: h.hubs.id, name: h.hubs.name, kind: h.kind, seq: h.seq, offsetMinutes: h.offset_minutes, isActive: h.hubs.is_active }))
        .sort((a, b) => (a.kind === b.kind ? a.seq - b.seq : a.kind === 'pickup' ? -1 : 1)),
    }))
    .sort((a, b) => `${a.origin} ${a.destination}`.localeCompare(`${b.origin} ${b.destination}`));
}

/** "5 h 30 min" */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function referenceFare(paise: number | null): string {
  return paise === null ? 'No reference fare, so no return deals here yet' : `Reference fare ${formatINR(paise)}`;
}

/** A pin's link on OpenStreetMap, to check it lands on the right spot. */
export function pinLink(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;
}

/** "29.2183, 79.5130" or "29.2183 79.5130", as copied from a map. */
export function parsePin(text: string): { lat: number; lng: number } | null {
  const match = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (match === null) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!(lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98)) return null;
  return { lat, lng };
}
