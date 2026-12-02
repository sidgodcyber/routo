/**
 * SOS alerts for the dashboard (D81). Runs as the signed-in admin: the
 * database lists alerts only for admins and lets only admins change them.
 */
import type { AdminClient } from './kyc-review.ts';

export interface SosAlert {
  id: string;
  status: 'open' | 'acknowledged' | 'resolved';
  createdAt: string;
  raisedByName: string | null;
  raisedByPhone: string | null;
  lat: number | null;
  lng: number | null;
  message: string | null;
  tripLabel: string | null;
  driverName: string | null;
  driverPhone: string | null;
  vehicle: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export async function fetchSosAlerts(client: AdminClient, includeResolved = false): Promise<SosAlert[]> {
  const { data, error } = await client.rpc('sos_list', { p_include_resolved: includeResolved });
  if (error) throw error;
  return (data ?? []).map((a) => ({
    id: a.id,
    status: a.status,
    createdAt: a.created_at,
    raisedByName: a.raised_by_name,
    raisedByPhone: a.raised_by_phone,
    lat: a.lat,
    lng: a.lng,
    message: a.message,
    tripLabel: a.trip_label,
    driverName: a.driver_name,
    driverPhone: a.driver_phone,
    vehicle: a.vehicle,
    acknowledgedAt: a.acknowledged_at,
    resolvedAt: a.resolved_at,
    resolutionNote: a.resolution_note,
  }));
}

/** How many alerts nobody has picked up yet, for the sidebar. */
export async function countOpenSos(client: AdminClient): Promise<number> {
  const { count, error } = await client.from('sos_alerts').select('id', { count: 'exact', head: true }).eq('status', 'open');
  if (error) throw error;
  return count ?? 0;
}

/** "Someone is on it": stops the alert flashing for colleagues. */
export async function acknowledgeSos(client: AdminClient, id: string, adminId: string): Promise<void> {
  const { error } = await client
    .from('sos_alerts')
    .update({ status: 'acknowledged', acknowledged_by: adminId, acknowledged_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'open');
  if (error) throw error;
}

export async function resolveSos(client: AdminClient, id: string, adminId: string, note: string): Promise<void> {
  const now = new Date().toISOString();
  const { data: current, error: readError } = await client.from('sos_alerts').select('acknowledged_at').eq('id', id).single();
  if (readError) throw readError;
  const { error } = await client
    .from('sos_alerts')
    .update({
      status: 'resolved',
      resolved_by: adminId,
      resolved_at: now,
      resolution_note: note,
      ...(current.acknowledged_at === null && { acknowledged_by: adminId, acknowledged_at: now }),
    })
    .eq('id', id);
  if (error) throw error;
}

/** One SOS text to staff (D82): to whom, and whether it went. */
export interface SosText {
  purpose: 'sos_oncall' | 'sos_backup';
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'not_sent';
  toName: string | null;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}

/** The texts sent about each alert, oldest first. */
export async function fetchSosTexts(client: AdminClient, alertIds: string[]): Promise<Map<string, SosText[]>> {
  const byAlert = new Map<string, SosText[]>();
  if (alertIds.length === 0) return byAlert;
  const { data, error } = await client
    .from('sms_messages')
    .select('sos_alert_id, purpose, status, to_name, error, created_at, sent_at')
    .in('sos_alert_id', alertIds)
    .order('created_at');
  if (error) throw error;
  for (const t of data) {
    const text: SosText = { purpose: t.purpose, status: t.status, toName: t.to_name, error: t.error, createdAt: t.created_at, sentAt: t.sent_at };
    byAlert.set(t.sos_alert_id, [...(byAlert.get(t.sos_alert_id) ?? []), text]);
  }
  return byAlert;
}

/** "Texted Neha (on call) at 14:05", "Backup not texted: No backup number is set." */
export function describeText(t: SosText, time: (iso: string) => string): { text: string; ok: boolean } {
  const who = t.purpose === 'sos_oncall' ? 'On-call' : 'Backup';
  const name = t.toName === null ? '' : ` ${t.toName}`;
  switch (t.status) {
    case 'sent':
      return { text: `${who}${name} texted ${time(t.sentAt ?? t.createdAt)}`, ok: true };
    case 'queued':
    case 'sending':
      return { text: `${who}${name}: text on its way`, ok: true };
    case 'failed':
      return { text: `${who}${name} not texted: ${t.error ?? 'the text failed.'}`, ok: false };
    case 'not_sent':
      return { text: `${who} not texted: ${t.error ?? 'no reason recorded.'}`, ok: false };
  }
}

/** A link that opens the position in any maps app or browser. */
export function mapLink(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`;
}
