'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type FormState, staffMessage } from '../../../lib/errors.ts';
import { parseRupees } from '../../../lib/format.ts';
import { parsePin } from '../../../lib/network.ts';
import { requireAdmin } from '../../../lib/session.ts';

const idSchema = z.uuid();
const SAVED: FormState = { error: null, done: 'Saved.' };

function text(form: FormData, name: string): string {
  return String(form.get(name) ?? '').trim();
}

function wholeNumber(form: FormData, name: string): number | null {
  const raw = text(form, name);
  return /^\d{1,5}$/.test(raw) ? Number(raw) : null;
}

/** Runs one change as the signed-in admin and refreshes the pages that show it. */
async function change(work: (client: Awaited<ReturnType<typeof requireAdmin>>['client']) => PromiseLike<{ error: unknown }>): Promise<FormState> {
  const { client } = await requireAdmin();
  const { error } = await work(client);
  if (error) return { error: staffMessage(error) };
  revalidatePath('/network');
  return SAVED;
}

export async function saveHubAction(_previous: FormState, form: FormData): Promise<FormState> {
  const rawId = text(form, 'id');
  const id = rawId === '' ? null : idSchema.safeParse(rawId);
  const cityId = idSchema.safeParse(form.get('cityId'));
  const pin = parsePin(text(form, 'pin'));
  if (id !== null && !id.success) return { error: 'This hub could not be found. Reload the page.' };
  if (!cityId.success) return { error: 'Choose the hub’s city.' };
  if (pin === null) return { error: 'Give the pin as latitude, longitude, like 29.2183, 79.5130 (copy it from a map).' };
  return change((client) =>
    client.rpc('hub_save', {
      // A new hub has no id yet; the generated types do not know the argument may be null.
      p_id: (id?.data ?? null) as string,
      p_city_id: cityId.data,
      p_name: text(form, 'name'),
      p_address: text(form, 'address'),
      p_landmark: text(form, 'landmark'),
      p_lat: pin.lat,
      p_lng: pin.lng,
    }),
  );
}

/** Opens or closes a hub. A closed hub takes no new trips; trips already listed keep it. */
export async function setHubOpenAction(_previous: FormState, form: FormData): Promise<FormState> {
  const id = idSchema.safeParse(form.get('id'));
  if (!id.success) return { error: 'This hub could not be found. Reload the page.' };
  const open = text(form, 'open') === 'yes';
  const result = await change((client) => client.from('hubs').update({ is_active: open }).eq('id', id.data));
  return result.error === null ? { error: null, done: open ? 'Open again.' : 'Closed for new trips.' } : result;
}

export async function addCityAction(_previous: FormState, form: FormData): Promise<FormState> {
  return change((client) => client.rpc('city_add', { p_name: text(form, 'name'), p_state: text(form, 'state') }));
}

export async function addRouteAction(_previous: FormState, form: FormData): Promise<FormState> {
  const origin = idSchema.safeParse(form.get('originCityId'));
  const dest = idSchema.safeParse(form.get('destCityId'));
  const km = wholeNumber(form, 'distanceKm');
  const minutes = wholeNumber(form, 'typicalMinutes');
  if (!origin.success || !dest.success) return { error: 'Choose where the route starts and ends.' };
  if (km === null || minutes === null) return { error: 'Give the distance in km and the usual time in minutes, as whole numbers.' };
  const result = await change((client) =>
    client.rpc('route_add', { p_origin_city_id: origin.data, p_dest_city_id: dest.data, p_distance_km: km, p_typical_minutes: minutes }),
  );
  return result.error === null ? { error: null, done: 'Route added. Now add its pickups and drops.' } : result;
}

export async function updateRouteAction(_previous: FormState, form: FormData): Promise<FormState> {
  const id = idSchema.safeParse(form.get('id'));
  const km = wholeNumber(form, 'distanceKm');
  const minutes = wholeNumber(form, 'typicalMinutes');
  const fareText = text(form, 'referenceFare');
  const fare = fareText === '' ? null : parseRupees(fareText);
  if (!id.success) return { error: 'This route could not be found. Reload the page.' };
  if (km === null || km < 1 || minutes === null || minutes < 10) return { error: 'Give the distance in km and the usual time in minutes, as whole numbers.' };
  if (fareText !== '' && (fare === null || fare <= 0)) return { error: 'Give the reference fare in rupees, or leave it empty.' };
  return change((client) =>
    client
      .from('routes')
      .update({ distance_km: km, typical_duration_min: minutes, reference_seat_fare_paise: fare, is_active: text(form, 'open') === 'yes' })
      .eq('id', id.data),
  );
}

export async function addStopAction(_previous: FormState, form: FormData): Promise<FormState> {
  const route = idSchema.safeParse(form.get('routeId'));
  const hub = idSchema.safeParse(form.get('hubId'));
  const kind = text(form, 'kind');
  const offset = wholeNumber(form, 'offsetMinutes');
  if (!route.success) return { error: 'This route could not be found. Reload the page.' };
  if (!hub.success) return { error: 'Choose a hub.' };
  if (kind !== 'pickup' && kind !== 'drop') return { error: 'Choose pickup or drop.' };
  if (offset === null) return { error: 'Give the minutes after the first pickup, as a whole number.' };
  return change((client) => client.rpc('route_stop_add', { p_route_id: route.data, p_hub_id: hub.data, p_kind: kind, p_offset_minutes: offset }));
}

export async function moveStopAction(_previous: FormState, form: FormData): Promise<FormState> {
  const route = idSchema.safeParse(form.get('routeId'));
  const hub = idSchema.safeParse(form.get('hubId'));
  if (!route.success || !hub.success) return { error: 'This stop could not be found. Reload the page.' };
  return change((client) => client.rpc('route_stop_move', { p_route_id: route.data, p_hub_id: hub.data, p_earlier: text(form, 'earlier') === 'yes' }));
}

export async function removeStopAction(_previous: FormState, form: FormData): Promise<FormState> {
  const route = idSchema.safeParse(form.get('routeId'));
  const hub = idSchema.safeParse(form.get('hubId'));
  if (!route.success || !hub.success) return { error: 'This stop could not be found. Reload the page.' };
  return change((client) => client.rpc('route_stop_remove', { p_route_id: route.data, p_hub_id: hub.data }));
}

/** The minutes after the first pickup for each stop of a route; trips already listed keep their times. */
export async function updateStopTimesAction(_previous: FormState, form: FormData): Promise<FormState> {
  const route = idSchema.safeParse(form.get('routeId'));
  if (!route.success) return { error: 'This route could not be found. Reload the page.' };
  const changes: { hubId: string; minutes: number }[] = [];
  for (const [name, value] of form.entries()) {
    if (!name.startsWith('offset:')) continue;
    const hub = idSchema.safeParse(name.slice('offset:'.length));
    const raw = String(value).trim();
    if (!hub.success || !/^\d{1,4}$/.test(raw) || Number(raw) > 3000) return { error: 'Give each stop’s minutes as a whole number from 0 to 3,000.' };
    changes.push({ hubId: hub.data, minutes: Number(raw) });
  }
  const { client } = await requireAdmin();
  for (const c of changes) {
    const { error } = await client.from('route_hubs').update({ offset_minutes: c.minutes }).eq('route_id', route.data).eq('hub_id', c.hubId);
    if (error) return { error: staffMessage(error) };
  }
  revalidatePath('/network');
  return SAVED;
}
