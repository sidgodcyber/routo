/** How the dashboard writes times and spans. Everything is shown in Indian time (D59). */
import { formatIndiaDateTime, formatIndianDate, indiaToday } from '@routo/shared';

/** "35 min", "5 h", "2 days": how long something has been waiting. */
export function waitingFor(since: string | Date, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
}

export function dateTime(iso: string): string {
  return formatIndiaDateTime(new Date(iso));
}

/** "Valid until 30/06/2028, 2 years left", "Expires in 12 days", "Expired on 01/11/2026". */
export function validity(expiresOn: string | null, today: string = indiaToday()): { text: string; soon: boolean } | null {
  if (expiresOn === null) return null;
  const days = Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const date = formatIndianDate(expiresOn);
  if (days < 0) return { text: `Expired on ${date}`, soon: true };
  if (days === 0) return { text: `Expires today, ${date}`, soon: true };
  if (days <= 60) return { text: `Valid until ${date}, ${days} ${days === 1 ? 'day' : 'days'} left`, soon: true };
  const months = Math.floor(days / 30.44);
  const left = months < 24 ? `${months} months left` : `${Math.floor(months / 12)} years left`;
  return { text: `Valid until ${date}, ${left}`, soon: false };
}

/** "150", "150.5", "₹1,200.00" as paise; null if it is not an amount of money. */
export function parseRupees(text: string): number | null {
  const clean = text.replace(/[₹,\s]/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}
