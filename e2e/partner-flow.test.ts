/**
 * Phase 3 from end to end, on the local stack: a driver signs in to Routo
 * Partner, starts KYC, uploads documents to Storage and sends them for
 * review; an admin reviews them in the dashboard's code; the driver adds a
 * vehicle, which the admin approves; the driver creates and publishes trips,
 * which passengers can then see.
 *
 * Both sides run the code the apps run: packages/mobile for Routo Partner and
 * apps/admin/lib for the dashboard, each signed in as itself under row level
 * security. Only setup and cleanup use the service role.
 *
 * Needs `pnpm db:start`. Run with `pnpm test:e2e`.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { BRAND } from '../packages/shared/src/brand.ts';
import { tmpdir } from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import { join } from 'node:path';
import { type SupabaseClient, createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AdminClient,
  decideDriver,
  decideVehicle,
  fetchDriverReview,
  fetchHistory,
  fetchReviewQueue,
  fetchVehicleReview,
  reviewDocument,
  reviewErrorMessage,
  signedFileUrls,
} from '../apps/admin/lib/kyc-review.ts';
import { UNREADABLE_NOTE, checkFiles } from '../apps/admin/lib/file-check.ts';
import { fetchPayouts } from '../apps/admin/lib/payouts.ts';
import { type RoutoClient, fetchAccount, friendlyError, requestOtp, saveProfile, verifyOtp } from '../packages/mobile/src/auth.ts';
import {
  addVehicle,
  createTrip,
  deleteDraftTrip,
  fetchMyTrips,
  fetchPartnerData,
  fetchTrip,
  fetchTripFormData,
  publishTrip,
  startKyc,
  submitKyc,
  uploadKycDocument,
} from '../packages/mobile/src/partner.ts';
import { fetchEarnings, fetchPayoutAccount, savePayoutAccount } from '../packages/mobile/src/earnings.ts';
import { partnerStep } from '../packages/shared/src/app-gate.ts';
import { parsePayoutAccount } from '../packages/shared/src/earnings.ts';
import { toStoredPhone } from '../packages/shared/src/auth.ts';
import type { Database } from '../packages/shared/src/database.types.ts';
import { addDays, indiaToday } from '../packages/shared/src/india-time.ts';
import { KYC_BUCKET, kycChecklist, newKycFileId, partnerStage, readyToSubmit, sniffKycFileType } from '../packages/shared/src/kyc.ts';
import { parseTripForm } from '../packages/shared/src/trip-form.ts';
import { run as runStaffScript } from '../scripts/lib/staff-user.mjs';
import { authUsers, localStack } from './support/local-stack.ts';

const stack = localStack();
// phone-otp uses 00005 and mobile-auth 00004; this file uses 00006.
const DRIVER_NUMBER = '9999900006';
const ADMIN_EMAIL = 'partner-flow-admin@routo.test';
const NEXT_YEAR = `${Number(indiaToday().slice(0, 4)) + 2}-06-30`;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const service: SupabaseClient<Database> = createClient<Database>(stack.url, stack.serviceRoleKey, noSession);
const driver: RoutoClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const admin: AdminClient = createClient<Database>(stack.url, stack.anonKey, noSession);
const visitor = createClient<Database>(stack.url, stack.anonKey, noSession);

/** A real image: a 2 by 2 PNG, built here so the test needs no file on disk. */
function tinyPng(): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0); // width
  header.writeUInt32BE(2, 4); // height
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  // Two rows, each a filter byte and two teal pixels.
  const pixels = Buffer.from([0, 20, 163, 139, 20, 163, 139, 0, 11, 77, 63, 11, 77, 63]);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(pixels)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
const PHOTO = tinyPng();
/** What a phone uploaded when it could not read the photo it had just taken (D68). */
const NOT_A_PHOTO = new TextEncoder().encode('File not found');

let driverId: string;
/** The audit log keeps earlier runs' entries; this run looks only at its own. */
const startedAt = new Date().toISOString();

/**
 * Accounts that have acted appear in audit_log, which is append-only and keeps
 * them, so this test reuses its two accounts and clears what the last run
 * left: the driver's trips, vehicles, documents, files and driver role.
 */
async function resetDriver(userId: string) {
  const must = async (p: PromiseLike<{ error: unknown }>) => {
    const { error } = await p;
    if (error) throw error;
  };
  await must(service.from('trips').delete().eq('driver_id', userId));
  await must(service.from('vehicles').delete().eq('driver_id', userId));
  await must(service.from('drivers').delete().eq('user_id', userId));
  await must(service.from('user_roles').delete().eq('user_id', userId).eq('role', 'driver'));
  const { data: files } = await service.storage.from(KYC_BUCKET).list(userId);
  if (files && files.length > 0) await service.storage.from(KYC_BUCKET).remove(files.map((f) => `${userId}/${f.name}`));
}

async function signInAdmin() {
  const password = `e2e-${crypto.randomUUID()}`;
  const existing = (await authUsers(stack)).find((u) => u.email === ADMIN_EMAIL);
  if (existing) {
    const { error } = await service.auth.admin.updateUserById(existing.id, { password });
    if (error) throw error;
  } else {
    const dir = await mkdtemp(join(tmpdir(), 'routo-e2e-'));
    try {
      const envPath = join(dir, '.env');
      await writeFile(envPath, `SUPABASE_URL=${stack.url}\nSUPABASE_SERVICE_ROLE_KEY=${stack.serviceRoleKey}\n`);
      await runStaffScript(['--email', ADMIN_EMAIL, '--role', 'admin'], envPath, {
        prompt: { visible: async () => 'no', hidden: async () => password },
        fetch: globalThis.fetch,
        log: () => {},
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const { error } = await admin.auth.signInWithPassword({ email: ADMIN_EMAIL, password });
  if (error) throw error;
}

async function upload(docType: 'driving_licence' | 'police_verification' | 'photo' | 'vehicle_rc' | 'permit' | 'insurance', vehicleId: string | null = null) {
  const needsExpiry = docType === 'driving_licence' || docType === 'permit' || docType === 'insurance';
  return uploadKycDocument(driver, {
    userId: driverId,
    docType,
    vehicleId,
    fileId: newKycFileId(),
    file: { body: PHOTO, contentType: 'image/png' },
    form: {
      docNumber: docType === 'driving_licence' ? 'UK04 20190012345' : null,
      expiresOn: needsExpiry ? NEXT_YEAR : null,
      issuedOn: docType === 'police_verification' ? addDays(indiaToday(), -30) : null,
    },
  });
}

beforeAll(async () => {
  const existing = (await authUsers(stack)).find((u) => u.phone === toStoredPhone(DRIVER_NUMBER));
  if (existing) await resetDriver(existing.id);
  await signInAdmin();
});

afterAll(async () => {
  if (driverId) await resetDriver(driverId);
});

describe('a driver gets verified', () => {
  it('signs in to Routo Partner and is shown onboarding until KYC starts', async () => {
    await requestOtp(driver, DRIVER_NUMBER);
    await verifyOtp(driver, DRIVER_NUMBER, '123456');
    const { data } = await driver.auth.getUser();
    driverId = data.user!.id;
    await saveProfile(driver, driverId, { fullName: 'Harish Bisht', gender: 'male' });

    const account = await fetchAccount(driver);
    expect(partnerStep({ status: 'signed-in', account })).toBe('onboarding');
  });

  it('starts KYC, which makes them a driver with documents to upload', async () => {
    await startKyc(driver, driverId, 'Harish Bisht');
    const account = await fetchAccount(driver);
    expect(account.roles).toContain('driver');
    expect(partnerStep({ status: 'signed-in', account })).toBe('ready');

    const data = await fetchPartnerData(driver, driverId);
    expect(partnerStage(data.driver!.kyc_status, data.vehicles)).toEqual({ stage: 'documents', rejected: false });
  });

  it('cannot send KYC for review before uploading the documents', async () => {
    await upload('photo');
    const error = await submitKyc(driver, driverId).catch((e: unknown) => e);
    expect(friendlyError(error)).toBe('Upload these before sending for review: Driving licence, Police verification.');
  });

  it('uploads the rest to Storage and sends KYC for review', async () => {
    await upload('driving_licence');
    await upload('police_verification');
    const data = await fetchPartnerData(driver, driverId);
    expect(readyToSubmit(kycChecklist(data.documents))).toBe(true);

    const { data: files } = await driver.storage.from(KYC_BUCKET).list(driverId);
    expect(files).toHaveLength(3);

    await submitKyc(driver, driverId);
    const after = await fetchPartnerData(driver, driverId);
    expect(partnerStage(after.driver!.kyc_status, after.vehicles)).toEqual({ stage: 'in-review' });
  });

  it('cannot upload a file type the bucket does not take', async () => {
    const gif = new TextEncoder().encode('GIF89a');
    const { error } = await driver.storage.from(KYC_BUCKET).upload(`${driverId}/${newKycFileId()}.jpg`, gif, { contentType: 'image/gif' });
    expect(friendlyError(error)).toBe('Upload a photo (JPEG or PNG) or a PDF.');
  });

  it('refuses to upload something that is not a photo, before it reaches Storage (D68)', async () => {
    const before = (await driver.storage.from(KYC_BUCKET).list(driverId)).data?.length;
    const error = await uploadKycDocument(driver, {
      userId: driverId,
      docType: 'photo',
      vehicleId: null,
      fileId: newKycFileId(),
      file: { body: NOT_A_PHOTO, contentType: 'image/jpeg' },
      form: { docNumber: null, expiresOn: null, issuedOn: null },
    }).catch((e: unknown) => e);
    expect(friendlyError(error)).toBe('That photo could not be read. Take it again.');
    expect((await driver.storage.from(KYC_BUCKET).list(driverId)).data?.length).toBe(before);
  });

  it('appears in the admin\'s queue, with files the admin can open', async () => {
    const queue = await fetchReviewQueue(admin);
    expect(queue.drivers.map((d) => d.userId)).toContain(driverId);

    const review = await fetchDriverReview(admin, driverId);
    expect(review?.phone).toBe(toStoredPhone(DRIVER_NUMBER));
    expect(review?.documents).toHaveLength(3);

    // Exactly the links the review page puts in its <img> tags: one per document in the checklist.
    const checklist = kycChecklist(review!.documents);
    const paths = checklist.flatMap((i) => (i.document === null ? [] : [i.document.storage_path]));
    expect(paths).toHaveLength(3);
    const urls = await signedFileUrls(admin, paths);
    for (const path of paths) {
      const response = await fetch(urls.get(path)!);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('content-type'), path).toBe('image/png');
      const bytes = new Uint8Array(await response.arrayBuffer());
      expect(sniffKycFileType(bytes), path).toBe('image/png');
      expect(bytes, path).toEqual(PHOTO);
    }
  });

  it('cannot be approved before the documents are', async () => {
    const error = await decideDriver(admin, driverId, { decision: 'approved' }).catch((e: unknown) => e);
    expect(reviewErrorMessage(error)).toBe(
      'Approve every required document first. Expired documents need a new upload from the driver.',
    );
  });

  it('is approved once the admin approves each document', async () => {
    const review = await fetchDriverReview(admin, driverId);
    for (const doc of review!.documents) await reviewDocument(admin, doc.id, { decision: 'approved' });
    await decideDriver(admin, driverId, { decision: 'approved' });

    const data = await fetchPartnerData(driver, driverId);
    expect(partnerStage(data.driver!.kyc_status, data.vehicles)).toEqual({ stage: 'add-vehicle' });

    const { data: log } = await admin
      .from('audit_log')
      .select('action, actor_id')
      .eq('entity', 'drivers')
      .eq('entity_id', driverId)
      .gte('created_at', startedAt)
      .order('id');
    expect(log?.map((l) => l.action)).toEqual(['kyc.driver.submitted', 'kyc.driver.approved']);
    expect(log?.[1]?.actor_id).not.toBe(driverId);
  });
});

describe('the driver adds a vehicle and lists trips', () => {
  let vehicleId: string;
  const registration = `UK04TB${String(Math.floor(1000 + Math.random() * 9000))}`;

  it('adds a vehicle, which waits for review', async () => {
    vehicleId = await addVehicle(driver, driverId, {
      registration_number: registration,
      make: 'Toyota',
      model: 'Innova Crysta',
      color: 'White',
      year: 2022,
      layout_code: 'suv_6_bench',
      has_ac: true,
    });
    for (const doc of ['vehicle_rc', 'permit', 'insurance'] as const) await upload(doc, vehicleId);

    const data = await fetchPartnerData(driver, driverId);
    expect(partnerStage(data.driver!.kyc_status, data.vehicles)).toEqual({ stage: 'vehicle-in-review' });
    expect(data.vehicles[0]?.layout.seats.map((s) => s.seat_code)).toEqual(['1A', '2A', '2B', '2C', '3A', '3C']);
  });

  it('cannot add the same registration number twice', async () => {
    const error = await addVehicle(driver, driverId, {
      registration_number: registration,
      make: 'Maruti',
      model: 'Ertiga',
      color: null,
      year: null,
      layout_code: 'suv_6_bench',
      has_ac: true,
    }).catch((e: unknown) => e);
    expect(friendlyError(error)).toBe(`This vehicle is already registered on ${BRAND.name}. Contact support if it's yours.`);
  });

  it('is approved by the admin after its documents', async () => {
    const queue = await fetchReviewQueue(admin);
    expect(queue.vehicles.map((v) => v.id)).toContain(vehicleId);

    const review = await fetchVehicleReview(admin, vehicleId);

    // A reason reaches the history, but the append-only audit log keeps only
    // the status: the reason sits where a deletion request can erase it (D62).
    const rc = review!.documents.find((d) => d.doc_type === 'vehicle_rc')!;
    await reviewDocument(admin, rc.id, { decision: 'rejected', note: 'RC photo is blurred' });
    const history = await fetchHistory(admin, { entity: 'vehicles', id: vehicleId, driverId }, review!.documents);
    expect(history[0]).toMatchObject({ what: 'RC rejected', who: 'Staff', note: 'RC photo is blurred' });
    const { data: entry } = await admin
      .from('audit_log')
      .select('after')
      .eq('entity_id', rc.id)
      .gte('created_at', startedAt)
      .order('id', { ascending: false })
      .limit(1)
      .single();
    expect(entry?.after).toEqual({ status: 'rejected' });

    for (const doc of review!.documents) await reviewDocument(admin, doc.id, { decision: 'approved' });
    await decideVehicle(admin, vehicleId, { decision: 'approved' });

    const data = await fetchPartnerData(driver, driverId);
    expect(partnerStage(data.driver!.kyc_status, data.vehicles)).toEqual({ stage: 'ready' });
  });

  it('creates and publishes a trip from the form, priced per seat', async () => {
    const form = await fetchTripFormData(driver);
    const route = form.routes.find((r) => r.origin === 'Haldwani' && r.destination === 'Delhi')!;
    const data = await fetchPartnerData(driver, driverId);
    const pickups = route.hubs.filter((h) => h.kind === 'pickup').map((h) => h.hubId);
    const drops = route.hubs.filter((h) => h.kind === 'drop').map((h) => h.hubId);

    const parsed = parseTripForm(
      {
        routeId: route.id,
        vehicleId,
        date: addDays(indiaToday(), 3),
        time: '06:30',
        basePrice: '650',
        frontExtra: '50',
        thirdRowDiscount: '100',
        pickupHubIds: pickups.slice(1),
        dropHubIds: drops,
        returnDeal: false,
      },
      { now: new Date(), bookingCutoffMinutes: form.settings.bookingCutoffMinutes, seats: data.vehicles[0]!.layout.seats },
    );
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));

    const tripId = await createTrip(driver, parsed.args, true);
    const trip = await fetchTrip(driver, tripId);
    expect(trip.status).toBe('scheduled');
    expect(trip.origin).toBe('Haldwani');
    expect(trip.stops.map((s) => s.name)).toEqual([
      'Haldwani Bus Stand',
      'Rudrapur Bus Stand',
      'Anand Vihar ISBT',
      'Kashmere Gate ISBT',
    ]);
    expect(trip.seats.map((s) => [s.code, s.pricePaise])).toEqual([
      ['1A', 70_000],
      ['2A', 65_000],
      ['2B', 65_000],
      ['2C', 65_000],
      ['3A', 55_000],
      ['3C', 55_000],
    ]);

    // Passengers see it without signing in.
    const { data: seen } = await visitor.from('trips').select('id, status').eq('id', tripId).single();
    expect(seen).toEqual({ id: tripId, status: 'scheduled' });
  });

  it('saves a draft, publishes it later, and deletes another draft', async () => {
    const form = await fetchTripFormData(driver);
    const route = form.routes.find((r) => r.origin === 'Delhi')!;
    const args = {
      p_vehicle_id: vehicleId,
      p_route_id: route.id,
      p_departure_at: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      p_base_seat_price_paise: 70_000,
      p_pickup_hub_ids: route.hubs.filter((h) => h.kind === 'pickup').map((h) => h.hubId),
      p_drop_hub_ids: route.hubs.filter((h) => h.kind === 'drop').map((h) => h.hubId),
      p_seat_adjustments: {},
      p_is_return_deal: false,
    };
    const draft = await createTrip(driver, args, false);
    const other = await createTrip(driver, { ...args, p_departure_at: new Date(Date.now() + 6 * 86_400_000).toISOString() }, false);

    const { data: hidden } = await visitor.from('trips').select('id').eq('id', draft);
    expect(hidden).toEqual([]);

    await publishTrip(driver, draft);
    await deleteDraftTrip(driver, other);

    const trips = await fetchMyTrips(driver, driverId);
    expect(trips.map((t) => [t.origin, t.status])).toEqual([
      ['Haldwani', 'scheduled'],
      ['Delhi', 'scheduled'],
    ]);
  });

  it('is told why a trip cannot be listed', async () => {
    const form = await fetchTripFormData(driver);
    const route = form.routes.find((r) => r.origin === 'Haldwani')!;
    const error = await createTrip(
      driver,
      {
        p_vehicle_id: vehicleId,
        p_route_id: route.id,
        p_departure_at: new Date(Date.now() + 86_400_000).toISOString(),
        p_base_seat_price_paise: 65_000,
        p_pickup_hub_ids: route.hubs.filter((h) => h.kind === 'pickup').map((h) => h.hubId),
        p_drop_hub_ids: route.hubs.filter((h) => h.kind === 'drop').map((h) => h.hubId),
        p_seat_adjustments: {},
        p_is_return_deal: true,
      },
      true,
    ).catch((e: unknown) => e);
    expect(friendlyError(error)).toBe('Return deals are not available on this route yet.');
  });

  it('cannot approve a document whose file is not a real photo or PDF, and tells the reviewer to reject it (D70)', async () => {
    // Put a damaged file straight into Storage, past the app's own check, as an older app version or another client could.
    const path = `${driverId}/${newKycFileId()}.jpg`;
    const stored = await driver.storage.from(KYC_BUCKET).upload(path, NOT_A_PHOTO, { contentType: 'image/jpeg' });
    expect(stored.error).toBeNull();
    const { data: doc, error } = await driver
      .from('driver_documents')
      .insert({ driver_id: driverId, vehicle_id: vehicleId, doc_type: 'vehicle_rc', storage_path: path })
      .select('id')
      .single();
    expect(error).toBeNull();

    // The review page's check, on the links it shows.
    const review = await fetchVehicleReview(admin, vehicleId);
    const rc = kycChecklist(review!.documents, { vehicleId }).find((i) => i.docType === 'vehicle_rc')!;
    expect(rc.document?.storage_path).toBe(path);
    const checks = await checkFiles(await signedFileUrls(admin, [path]), [path]);
    expect(checks.get(path)).toEqual({ readable: false, reason: 'This file is not a readable photo or PDF.' });

    // Approving is refused on the server, whatever the page shows.
    const refused = await reviewDocument(admin, doc!.id, { decision: 'approved' }).catch((e: unknown) => e);
    expect(reviewErrorMessage(refused)).toBe(`This file is not a readable photo or PDF. ${UNREADABLE_NOTE}`);
    const { data: still } = await admin.from('driver_documents').select('status').eq('id', doc!.id).single();
    expect(still).toEqual({ status: 'pending' });

    // Rejecting it works, so the driver is asked for a new upload.
    await reviewDocument(admin, doc!.id, { decision: 'rejected', note: 'The file is damaged. Take the photo again.' });
  });
});

describe('the driver is set up to be paid (D99)', () => {
  it('adds bank and UPI details, sees them again, and changes them', async () => {
    expect(await fetchPayoutAccount(driver, driverId)).toBeNull();
    const first = parsePayoutAccount({ holder: 'Harish Bisht', account: '', confirmAccount: '', ifsc: '', upi: 'harish.bisht@okaxis' });
    if (!first.ok) throw new Error('the UPI details should be accepted');
    await savePayoutAccount(driver, driverId, first.account);
    expect(await fetchPayoutAccount(driver, driverId)).toEqual(first.account);

    const second = parsePayoutAccount({ holder: 'Harish Bisht', account: '1234 5678 9012', confirmAccount: '123456789012', ifsc: 'sbin0001234', upi: '' });
    if (!second.ok) throw new Error('the bank details should be accepted');
    await savePayoutAccount(driver, driverId, second.account);
    expect(await fetchPayoutAccount(driver, driverId)).toEqual({
      account_holder_name: 'Harish Bisht',
      bank_account_number: '123456789012',
      ifsc: 'SBIN0001234',
      upi_vpa: null,
    });
  });

  it('sees empty earnings before any trip has ended, and staff see the payouts page', async () => {
    expect(await fetchEarnings(driver)).toEqual({ unsettled_paise: 0, pending_paise: 0, paid_total_paise: 0, entries: [], payouts: [] });
    const view = await fetchPayouts(admin);
    expect(view.week_end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${view.week_end}T00:00:00Z`).getUTCDay()).toBe(0);
    // A driver cannot read the staff page.
    await expect(fetchPayouts(driver as unknown as AdminClient)).rejects.toMatchObject({ code: 'RT001' });
  });
});
