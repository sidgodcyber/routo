/**
 * Driver KYC as Routo Partner and the admin dashboard see it: what each
 * document is, where a driver stands, and the document and vehicle forms.
 * Platform-free, so the database rules and these can be tested side by side.
 */
import { z } from 'zod';
import {
  DRIVER_KYC_DOCS,
  type KycDocType,
  type KycStatus,
  VEHICLE_KYC_DOCS,
  type VehicleStatus,
} from './enums.ts';
import { indiaToday } from './india-time.ts';

/** The private Storage bucket for KYC files. Each driver has a folder named after their user ID (D52). */
export const KYC_BUCKET = 'kyc-documents';

export const KYC_FILE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
} as const;

export type KycFileType = keyof typeof KYC_FILE_TYPES;

/** The largest file the bucket accepts. */
export const KYC_MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Where a new upload goes: `<driver id>/<random id>.<ext>`, which the database also insists on. */
export function kycFilePath(driverId: string, fileId: string, contentType: KycFileType): string {
  return `${driverId}/${fileId}.${KYC_FILE_TYPES[contentType]}`;
}

/**
 * A fresh file name for an upload. Not a secret: the folder's access rules
 * protect the file, and the database refuses a name used twice.
 */
export function newKycFileId(now: number = Date.now(), random: () => number = Math.random): string {
  const tail = Array.from({ length: 12 }, () => Math.floor(random() * 36).toString(36)).join('');
  return `${now.toString(36)}-${tail}`;
}

export interface KycDocInfo {
  /** Matches private.kyc_doc_label() in the database; a test compares them. */
  label: string;
  /** What a good photo of it looks like. */
  hint: string;
  /** Licences, permits and insurance lapse; the trip check compares the date with the travel date. */
  needsExpiry: boolean;
  /** Label for the number printed on it, when it has one worth recording. */
  numberLabel: string | null;
}

export const KYC_DOCS: Record<KycDocType, KycDocInfo> = {
  driving_licence: {
    label: 'Driving licence',
    hint: 'The side with your photo. All four corners in the picture, no glare.',
    needsExpiry: true,
    numberLabel: 'Licence number',
  },
  police_verification: {
    label: 'Police verification',
    hint: 'The certificate from your police station or the state police website.',
    needsExpiry: false,
    numberLabel: null,
  },
  photo: {
    label: 'Your photo',
    hint: 'A clear photo of your face in good light, without sunglasses or a cap.',
    needsExpiry: false,
    numberLabel: null,
  },
  vehicle_rc: {
    label: 'Registration certificate (RC)',
    hint: 'The page with the registration number and the owner\'s name.',
    needsExpiry: false,
    numberLabel: null,
  },
  permit: {
    label: 'Permit',
    hint: 'The commercial (taxi or tourist) permit for this vehicle.',
    needsExpiry: true,
    numberLabel: 'Permit number',
  },
  insurance: {
    label: 'Insurance',
    hint: 'The policy page showing the vehicle number and the cover dates.',
    needsExpiry: true,
    numberLabel: 'Policy number',
  },
};

/** A row of public.driver_documents, as far as the apps use it. */
export interface KycDocument {
  id: string;
  doc_type: KycDocType;
  vehicle_id: string | null;
  storage_path: string;
  doc_number: string | null;
  /** YYYY-MM-DD */
  expires_on: string | null;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  created_at: string;
}

export type DocState = 'missing' | 'pending' | 'approved' | 'rejected' | 'expired';

export interface ChecklistItem {
  docType: KycDocType;
  state: DocState;
  /** The latest upload of this document, if any. Older ones are history. */
  document: KycDocument | null;
}

/** The newest upload of one document, for the driver or for one vehicle. */
export function latestDocument(
  documents: readonly KycDocument[],
  docType: KycDocType,
  vehicleId: string | null,
): KycDocument | null {
  let latest: KycDocument | null = null;
  for (const d of documents) {
    if (d.doc_type !== docType || d.vehicle_id !== vehicleId) continue;
    if (latest === null || d.created_at > latest.created_at) latest = d;
  }
  return latest;
}

/**
 * Where each required document stands: the driver's three when `vehicleId`
 * is null, or one vehicle's three. Judged by the latest upload only.
 */
export function kycChecklist(
  documents: readonly KycDocument[],
  { vehicleId = null, today = indiaToday() }: { vehicleId?: string | null; today?: string } = {},
): ChecklistItem[] {
  const required = vehicleId === null ? DRIVER_KYC_DOCS : VEHICLE_KYC_DOCS;
  return required.map((docType) => {
    const document = latestDocument(documents, docType, vehicleId);
    let state: DocState;
    if (document === null) state = 'missing';
    else if (document.expires_on !== null && document.expires_on < today) state = 'expired';
    else state = document.status;
    return { docType, state, document };
  });
}

/** Every document is uploaded and none is rejected or lapsed: the driver can send KYC for review. */
export function readyToSubmit(checklist: readonly ChecklistItem[]): boolean {
  return checklist.every((item) => item.state === 'pending' || item.state === 'approved');
}

/** Every document is approved: an admin can approve the driver or vehicle. */
export function allApproved(checklist: readonly ChecklistItem[]): boolean {
  return checklist.every((item) => item.state === 'approved');
}

/**
 * What Routo Partner's Trips tab shows, from the KYC status and the vehicles.
 * A driver lists trips only when both they and a vehicle are approved.
 */
export type PartnerStage =
  | { stage: 'documents'; rejected: boolean }
  | { stage: 'in-review' }
  | { stage: 'suspended' }
  | { stage: 'add-vehicle' }
  | { stage: 'vehicle-in-review' }
  | { stage: 'ready' };

export function partnerStage(kycStatus: KycStatus | null, vehicles: readonly { status: VehicleStatus }[]): PartnerStage {
  switch (kycStatus) {
    case null:
    case 'draft':
      return { stage: 'documents', rejected: false };
    case 'rejected':
      return { stage: 'documents', rejected: true };
    case 'submitted':
      return { stage: 'in-review' };
    case 'suspended':
      return { stage: 'suspended' };
    case 'approved':
      if (vehicles.some((v) => v.status === 'approved')) return { stage: 'ready' };
      if (vehicles.some((v) => v.status === 'pending' || v.status === 'rejected')) return { stage: 'vehicle-in-review' };
      return { stage: 'add-vehicle' };
  }
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

/** "31/12/2030", "31-12-2030" or "31.12.2030" to "2030-12-31", or null if it is not a real date. */
export function parseIndianDate(input: string): string | null {
  const match = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(input);
  if (match === null) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "2030-12-31" to "31/12/2030". */
export function formatIndianDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

export interface DocumentFormInput {
  docNumber: string;
  /** As typed, DD/MM/YYYY. */
  expiresOn: string;
}

export interface DocumentForm {
  docNumber: string | null;
  /** YYYY-MM-DD */
  expiresOn: string | null;
}

export type DocumentFormErrors = Partial<Record<keyof DocumentFormInput, string>>;

/** The details typed next to a document photo. The database checks the same expiry rules. */
export function parseDocumentForm(
  docType: KycDocType,
  input: DocumentFormInput,
  today: string = indiaToday(),
): { ok: true; form: DocumentForm } | { ok: false; errors: DocumentFormErrors } {
  const errors: DocumentFormErrors = {};
  const info = KYC_DOCS[docType];

  const docNumber = input.docNumber.trim().toUpperCase().replace(/\s+/g, ' ');
  if (docNumber.length > 40) errors.docNumber = 'Keep it under 40 characters';

  let expiresOn: string | null = null;
  if (input.expiresOn.trim() === '') {
    if (info.needsExpiry) errors.expiresOn = 'Enter the expiry date';
  } else {
    expiresOn = parseIndianDate(input.expiresOn);
    if (expiresOn === null) errors.expiresOn = 'Enter the date as DD/MM/YYYY';
    else if (expiresOn < today) errors.expiresOn = 'This has expired. Upload the current one.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, form: { docNumber: docNumber === '' || info.numberLabel === null ? null : docNumber, expiresOn } };
}

/** Seat layouts a driver can choose, in words. Codes match public.seat_layouts. */
export const LAYOUT_CHOICES = [
  { value: 'sedan_4', label: 'Sedan or hatchback, 4 seats' },
  { value: 'suv_6_bench', label: 'SUV, 3-seat middle row, 6 seats' },
  { value: 'suv_6_captain', label: 'SUV, captain seats, 6 seats' },
  { value: 'tempo_12', label: 'Tempo traveller, 12 seats' },
] as const;

export type LayoutCode = (typeof LAYOUT_CHOICES)[number]['value'];

/** "uk 04 ta-1234" to "UK04TA1234": how registration numbers are stored. */
export function normaliseRegistration(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// State code, district, series letters, number; or the BH series (22BH1234AA).
const REGISTRATION = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

/** "UK04TA1234" to "UK 04 TA 1234", for showing it back. */
export function formatRegistration(stored: string): string {
  const bh = /^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/.exec(stored);
  if (bh) return bh.slice(1).join(' ');
  const std = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/.exec(stored);
  if (std) return std.slice(1).filter((part) => part !== '').join(' ');
  return stored;
}

export interface VehicleFormInput {
  registration: string;
  make: string;
  model: string;
  colour: string;
  year: string;
  layout: string | undefined;
  hasAc: boolean;
}

export type VehicleFormErrors = Partial<Record<Exclude<keyof VehicleFormInput, 'hasAc'>, string>>;

/** The columns of public.vehicles a driver fills in. */
export interface VehicleForm {
  registration_number: string;
  make: string;
  model: string;
  color: string | null;
  year: number | null;
  layout_code: LayoutCode;
  has_ac: boolean;
}

const shortText = z.string().trim().min(2, 'Enter at least 2 letters').max(40, 'Keep it under 40 characters');

export function parseVehicleForm(
  input: VehicleFormInput,
  thisYear: number = Number(indiaToday().slice(0, 4)),
): { ok: true; form: VehicleForm } | { ok: false; errors: VehicleFormErrors } {
  const errors: VehicleFormErrors = {};

  const registration = normaliseRegistration(input.registration);
  if (registration === '') errors.registration = 'Enter the registration number';
  else if (!REGISTRATION.test(registration)) errors.registration = 'Enter it as on the number plate, like UK 04 TA 1234';

  const make = shortText.safeParse(input.make);
  if (!make.success) errors.make = make.error.issues[0]?.message ?? 'Check this';
  const model = shortText.safeParse(input.model);
  if (!model.success) errors.model = model.error.issues[0]?.message ?? 'Check this';

  const colour = input.colour.trim();
  if (colour.length > 30) errors.colour = 'Keep it under 30 characters';

  let year: number | null = null;
  if (input.year.trim() !== '') {
    year = /^\d{4}$/.test(input.year.trim()) ? Number(input.year.trim()) : Number.NaN;
    if (!(year >= 2000 && year <= thisYear + 1)) errors.year = `Enter a year between 2000 and ${thisYear + 1}`;
  }

  const layout = LAYOUT_CHOICES.find((c) => c.value === input.layout)?.value;
  if (layout === undefined) errors.layout = 'Choose one';

  if (Object.keys(errors).length > 0 || !make.success || !model.success || layout === undefined) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    form: {
      registration_number: registration,
      make: make.data,
      model: model.data,
      color: colour === '' ? null : colour,
      year,
      layout_code: layout,
      has_ac: input.hasAc,
    },
  };
}
