/**
 * Dates and times as Routo's users read them: in India (UTC+5:30, no daylight
 * saving), whatever time zone a phone or server happens to be set to (D59).
 */

const IST_OFFSET_MS = 330 * 60_000;

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** The wall clock in India at `instant`, as a Date whose UTC fields read as Indian time. */
function indiaClock(instant: Date): Date {
  return new Date(instant.getTime() + IST_OFFSET_MS);
}

/** "2026-12-03": the date in India at `instant`. */
export function indiaDate(instant: Date): string {
  return indiaClock(instant).toISOString().slice(0, 10);
}

/** Today's date in India. */
export function indiaToday(now: Date = new Date()): string {
  return indiaDate(now);
}

/** "09:05": the time in India at `instant`, 24-hour. */
export function indiaTime(instant: Date): string {
  return indiaClock(instant).toISOString().slice(11, 16);
}

/** The instant that is `time` ("HH:MM") on `date` ("YYYY-MM-DD") in India. */
export function indiaDateTime(date: string, time: string): Date {
  const instant = new Date(`${date}T${time}:00.000Z`);
  if (Number.isNaN(instant.getTime())) throw new RangeError(`not a date and time: ${date} ${time}`);
  return new Date(instant.getTime() - IST_OFFSET_MS);
}

/** "Wed 3 Dec": a date ("YYYY-MM-DD") as a short label. */
export function formatDayLabel(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]}`;
}

/** "Wed 3 Dec, 09:30": an instant in Indian time. */
export function formatIndiaDateTime(instant: Date): string {
  return `${formatDayLabel(indiaDate(instant))}, ${indiaTime(instant)}`;
}

/** "YYYY-MM-DD" plus `days`. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The next `count` days in India, starting today, labelled for a picker. */
export function upcomingDays(now: Date = new Date(), count = 14): { value: string; label: string }[] {
  const today = indiaDate(now);
  return Array.from({ length: count }, (_, i) => {
    const value = addDays(today, i);
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : formatDayLabel(value);
    return { value, label };
  });
}

/** "9:30", "09:30" or "0930" to "09:30" (24-hour), or null. */
export function parseClockTime(input: string): string | null {
  const match = /^\s*(\d{1,2})[:.]?(\d{2})\s*$/.exec(input);
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
