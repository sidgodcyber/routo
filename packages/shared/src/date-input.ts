/**
 * Typing dates as DD/MM/YYYY on a phone's number pad, and the month grid
 * of the calendar beside each date field. The form still checks the date
 * with parseIndianDate (kyc.ts); this only shapes what is typed.
 */

/**
 * The field's new text after a keystroke: digits only, with the slashes
 * put in for the person. Typing "09092030" gives "09/09/2030", and the slash
 * appears as soon as the day or the month is complete ("09" → "09/").
 * Deleting a slash also deletes the digit before it, so backspace never
 * gets stuck on a slash the person did not type.
 */
export function typeIndianDate(previous: string, next: string): string {
  const deleting = next.length < previous.length;
  let digits = next.replace(/\D/g, '');
  if (deleting && previous.endsWith('/') && next === previous.slice(0, -1)) digits = digits.slice(0, -1);
  digits = digits.slice(0, 8);

  const day = digits.slice(0, 2);
  const month = digits.slice(2, 4);
  const year = digits.slice(4, 8);
  // A slash right after a complete day or month: always when typing forward, and when
  // deleting only if the person deleted a digit after it ("09/0" → "09/").
  const trailing = !deleting || next.endsWith('/');
  let text = day;
  if (digits.length > 2 || (digits.length === 2 && trailing)) text += '/';
  text += month;
  if (digits.length > 4 || (digits.length === 4 && trailing)) text += '/';
  text += year;
  return text;
}

/** "2030-09-09" from a day, a month (1-12) and a year. */
export function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The weeks of a month for a calendar, Monday first: each week has seven
 * cells, a day number or null for days of the neighbouring months.
 */
export function monthGrid(year: number, month: number): (number | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7; // Monday is 0
  const cells: (number | null)[] = [...Array<null>(offset).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
