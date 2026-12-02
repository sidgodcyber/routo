/**
 * The platform's settings as staff see and change them (D88): each value in
 * the unit people think in (per cent, rupees, minutes), the limits the
 * database enforces, and the history of changes. Also the on-call contacts
 * for SOS texts (D82), which only admins can read.
 */
import {
  type PlatformSettings,
  SETTINGS_COLUMNS,
  formatINR,
  formatIndianMobile,
  parseIndianMobile,
  platformSettingsFromRow,
  platformSettingsSchema,
  platformSettingsToRow,
  toStoredPhone,
} from '@routo/shared';
import type { AdminClient } from './kyc-review.ts';

type Key = keyof PlatformSettings;

/** How a value is typed and shown. */
type Unit = 'percent' | 'rupees' | 'minutes' | 'hours' | 'months' | 'seats' | 'holds' | 'yesno';

export interface SettingField {
  key: Key;
  label: string;
  help: string;
  unit: Unit;
  /** The limits, in the unit shown (the database's CHECK constraints). */
  min: number;
  max: number | null;
}

export interface SettingGroup {
  title: string;
  fields: SettingField[];
}

export const SETTING_GROUPS: SettingGroup[] = [
  {
    title: 'Money',
    fields: [
      { key: 'commissionBps', label: 'Commission', help: 'The platform’s share of each fare, before GST. Never above 20% (rule 9). New bookings only.', unit: 'percent', min: 0, max: 20 },
      { key: 'gstRateBps', label: 'GST rate', help: 'GST inside the listed seat price. Confirm with the CA before changing.', unit: 'percent', min: 0, max: 28 },
    ],
  },
  {
    title: 'Booking',
    fields: [
      { key: 'seatHoldMinutes', label: 'Seat hold', help: 'How long chosen seats are kept while the passenger pays.', unit: 'minutes', min: 1, max: 30 },
      { key: 'paymentWindowMinutes', label: 'Time to finish paying', help: 'Starting to pay extends the hold once, to this.', unit: 'minutes', min: 1, max: 30 },
      { key: 'bookingCutoffMinutes', label: 'Bookings close', help: 'Before departure, so the passenger list is final (rule 4).', unit: 'minutes', min: 0, max: 1440 },
      { key: 'tripStartWindowMinutes', label: 'Earliest start', help: 'How long before departure a driver may start the trip.', unit: 'minutes', min: 0, max: 180 },
    ],
  },
  {
    title: 'Holding seats without paying',
    fields: [
      { key: 'maxHeldSeatsPerAccount', label: 'Seats one account may hold', help: 'At once, across all trips.', unit: 'seats', min: 1, max: 30 },
      { key: 'unpaidHoldsPerTripLimit', label: 'Unpaid holds per trip', help: 'Holds let run out on one trip in a day before the account is stopped on it.', unit: 'holds', min: 1, max: 20 },
      { key: 'unpaidHoldBlockHours', label: 'Stopped for', help: 'How long the account then cannot hold seats on that trip.', unit: 'hours', min: 1, max: 72 },
    ],
  },
  {
    title: 'Cancellations (rule 8)',
    fields: [
      { key: 'cancellationWindowHours', label: 'Free to cancel until', help: 'Before departure. Later, the fee below applies per seat.', unit: 'hours', min: 0, max: 720 },
      { key: 'cancellationFeeBps', label: 'Fee', help: 'Of the seat price.', unit: 'percent', min: 0, max: 100 },
      { key: 'cancellationFeeCapPaise', label: 'Fee at most', help: 'Per seat.', unit: 'rupees', min: 0, max: null },
      { key: 'refundAfterBookingClose', label: 'Refund after bookings close', help: 'Or for a no-show. Off: the driver is paid for the seat.', unit: 'yesno', min: 0, max: 1 },
    ],
  },
  {
    title: 'Safety and service',
    fields: [
      { key: 'sosBackupAfterMinutes', label: 'Text the SOS backup after', help: 'If nobody taps “I’m on it” on an SOS by then.', unit: 'minutes', min: 1, max: 30 },
      { key: 'complaintResponseHours', label: 'Answer complaints within', help: 'The deadline is fixed when a complaint is raised.', unit: 'hours', min: 1, max: 720 },
      { key: 'policeVerificationMaxAgeMonths', label: 'Police certificate older than', help: 'Flagged on the KYC review page.', unit: 'months', min: 1, max: 36 },
    ],
  },
];

const ALL_FIELDS = SETTING_GROUPS.flatMap((g) => g.fields);

const UNIT_WORD: Record<Unit, string> = {
  percent: '%',
  rupees: '₹',
  minutes: 'min',
  hours: 'h',
  months: 'months',
  seats: 'seats',
  holds: 'holds',
  yesno: '',
};

export function unitWord(unit: Unit): string {
  return UNIT_WORD[unit];
}

/** The stored value as it is typed in the form: 1200 bps is "12", 10000 paise is "100". */
export function toFormValue(field: SettingField, value: number | boolean): string {
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (field.unit === 'percent') return trimZeros(value / 100);
  if (field.unit === 'rupees') return trimZeros(value / 100);
  return String(value);
}

/** The stored value shown in a sentence: "12%", "₹100", "8 min", "Yes". */
export function showValue(field: SettingField, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value !== 'number') return '—';
  if (field.unit === 'percent') return `${trimZeros(value / 100)}%`;
  if (field.unit === 'rupees') return formatINR(value);
  return `${value} ${UNIT_WORD[field.unit]}`;
}

function trimZeros(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** Reads the form back into settings, in the database's units, or says what is wrong. */
export function settingsFromForm(form: FormData): { ok: true; settings: PlatformSettings } | { ok: false; error: string } {
  const values: Record<string, number | boolean> = {};
  for (const field of ALL_FIELDS) {
    const raw = String(form.get(field.key) ?? '').trim();
    if (field.unit === 'yesno') {
      values[field.key] = raw === 'yes';
      continue;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { ok: false, error: `${field.label}: give a number${field.unit === 'percent' || field.unit === 'rupees' ? ', up to 2 decimals' : ''}.` };
    const shown = Number(raw);
    if (shown < field.min || (field.max !== null && shown > field.max)) {
      return { ok: false, error: `${field.label} must be ${field.max === null ? `at least ${field.min}` : `between ${field.min} and ${field.max}`}${field.unit === 'percent' ? '%' : ''}.` };
    }
    const scaled = field.unit === 'percent' || field.unit === 'rupees' ? Math.round(shown * 100) : shown;
    if (!Number.isInteger(scaled)) return { ok: false, error: `${field.label}: give a whole number.` };
    values[field.key] = scaled;
  }
  const parsed = platformSettingsSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: 'One of the values is outside its limits. Check the form.' };
  return { ok: true, settings: parsed.data };
}

export async function fetchSettings(client: AdminClient): Promise<PlatformSettings> {
  const { data, error } = await client.from('platform_settings').select('*').single();
  if (error) throw error;
  return platformSettingsFromRow(data);
}

export async function saveSettings(client: AdminClient, settings: PlatformSettings): Promise<void> {
  const { error } = await client.from('platform_settings').update(platformSettingsToRow(settings)).eq('id', true);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export interface SettingsChange {
  at: string;
  who: string;
  changes: { label: string; from: string; to: string }[];
}

const FIELD_BY_COLUMN = new Map(ALL_FIELDS.map((f) => [SETTINGS_COLUMNS[f.key] as string, f] as const));

/** What changed in one history row, in words; columns staff do not set are left out. */
export function describeChange(oldValues: Record<string, unknown>, newValues: Record<string, unknown>): { label: string; from: string; to: string }[] {
  return [...FIELD_BY_COLUMN.entries()]
    .filter(([column]) => JSON.stringify(oldValues[column]) !== JSON.stringify(newValues[column]))
    .map(([column, field]) => ({ label: field.label, from: showValue(field, oldValues[column]), to: showValue(field, newValues[column]) }));
}

export async function fetchSettingsHistory(client: AdminClient, limit = 30): Promise<SettingsChange[]> {
  const { data, error } = await client.rpc('settings_history_list', { p_limit: limit });
  if (error) throw error;
  return (data ?? [])
    .map((h) => ({
      at: h.changed_at,
      who: h.changed_by,
      changes: describeChange(h.old_values as Record<string, unknown>, h.new_values as Record<string, unknown>),
    }))
    .filter((h) => h.changes.length > 0);
}

// ---------------------------------------------------------------------------
// On-call contacts for SOS texts (D82)
// ---------------------------------------------------------------------------

export interface AlertContacts {
  oncallName: string | null;
  oncallPhone: string | null;
  backupName: string | null;
  backupPhone: string | null;
  updatedAt: string;
}

export async function fetchAlertContacts(client: AdminClient): Promise<AlertContacts> {
  const { data, error } = await client.from('alert_contacts').select('oncall_name, oncall_phone, backup_name, backup_phone, updated_at').single();
  if (error) throw error;
  return {
    oncallName: data.oncall_name,
    oncallPhone: data.oncall_phone,
    backupName: data.backup_name,
    backupPhone: data.backup_phone,
    updatedAt: data.updated_at,
  };
}

/** A stored phone as people type it, for the form. */
export function phoneForForm(stored: string | null): string {
  return stored === null ? '' : formatIndianMobile(stored);
}

type Person = { name: string | null; phone: string | null };

function readPerson(form: FormData, prefix: 'oncall' | 'backup', label: string): { ok: true; person: Person } | { ok: false; error: string } {
  const name = String(form.get(`${prefix}Name`) ?? '').trim();
  const phoneText = String(form.get(`${prefix}Phone`) ?? '').trim();
  if (name === '' && phoneText === '') return { ok: true, person: { name: null, phone: null } };
  if (name === '' || name.length > 80) return { ok: false, error: `Give the ${label}’s name (up to 80 characters).` };
  const national = parseIndianMobile(phoneText);
  if (national === null) return { ok: false, error: `The ${label}’s number must be an Indian mobile number, like 98765 43210.` };
  return { ok: true, person: { name, phone: toStoredPhone(national) } };
}

export function contactsFromForm(form: FormData): { ok: true; oncall: Person; backup: Person } | { ok: false; error: string } {
  const oncall = readPerson(form, 'oncall', 'on-call person');
  if (!oncall.ok) return oncall;
  const backup = readPerson(form, 'backup', 'backup');
  if (!backup.ok) return backup;
  if (oncall.person.phone === null && backup.person.phone !== null) return { ok: false, error: 'Set the on-call number first; the backup is texted only after it.' };
  if (oncall.person.phone !== null && oncall.person.phone === backup.person.phone) return { ok: false, error: 'The backup must be a different number.' };
  return { ok: true, oncall: oncall.person, backup: backup.person };
}

export async function saveAlertContacts(client: AdminClient, oncall: Person, backup: Person): Promise<void> {
  const { error } = await client
    .from('alert_contacts')
    .update({ oncall_name: oncall.name, oncall_phone: oncall.phone, backup_name: backup.name, backup_phone: backup.phone })
    .eq('id', true);
  if (error) throw error;
}
