/**
 * Phase 3: driver KYC. Who may upload, read and delete KYC files; what a
 * driver must upload before sending KYC for review; and the audit trail of
 * every review. Run as app clients would reach the database, under row level
 * security; each test is rolled back.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KYC_DOCS } from '../../packages/shared/src/kyc.ts';
import { ERR, as, closeDb, pgError, sql, user } from './support/db.ts';
import { createAdmin, createApprovedDriver, createDraftDriver, createUser, createVehicle, kycPath } from './support/fixtures.ts';

afterAll(closeDb);

const BUCKET = 'kyc-documents';
const RT001 = 'RT001';
const FUTURE = '2031-01-01';

let admin: string;
let driver: string;
let otherDriver: string;
let passenger: string;

beforeAll(async () => {
  admin = await createAdmin();
  driver = await createDraftDriver('Amit Singh');
  otherDriver = await createDraftDriver('Neha Verma');
  passenger = await createUser('Riya Sharma');
});

/** Records a file in the bucket the way Supabase Storage does when the app uploads one. */
function upload(c: pg.ClientBase, path: string, bucket = BUCKET) {
  return c.query('insert into storage.objects (bucket_id, name) values ($1, $2) returning name', [bucket, path]);
}

/** A month ago: a fresh police certificate. */
const RECENT = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

/** Adds a document as the app does, with the details each type needs (a licence's number, a certificate's issue date). */
function addDocument(c: pg.ClientBase, driverId: string, docType: string, expiresOn: string | null = null, path = kycPath(driverId)) {
  return c.query(
    `insert into public.driver_documents (driver_id, doc_type, storage_path, expires_on, doc_number, issued_on)
     values ($1, $2, $3, $4, $5, $6) returning id, status`,
    [
      driverId,
      docType,
      path,
      expiresOn,
      docType === 'driving_licence' ? 'UK04 20190012345' : null,
      docType === 'police_verification' ? RECENT : null,
    ],
  );
}

async function uploadDriverDocs(c: pg.ClientBase, driverId: string) {
  await addDocument(c, driverId, 'driving_licence', FUTURE);
  await addDocument(c, driverId, 'police_verification');
  await addDocument(c, driverId, 'photo');
}

describe('the kyc-documents bucket', () => {
  it('is private, small, and takes only photos and PDFs', async () => {
    const [bucket] = await sql('select public, file_size_limit, allowed_mime_types from storage.buckets where id = $1', [BUCKET]);
    expect(bucket).toEqual({
      public: false,
      file_size_limit: 10 * 1024 * 1024,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    });
  });

  it('a driver uploads into their own folder and reads it back', async () => {
    await as(user(driver), async (c) => {
      const path = kycPath(driver);
      await upload(c, path);
      const { rows } = await c.query('select name from storage.objects where name = $1', [path]);
      expect(rows).toEqual([{ name: path }]);
    });
  });

  it('a driver cannot upload into another driver\'s folder', async () => {
    const err = await pgError(as(user(driver), (c) => upload(c, kycPath(otherDriver))));
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('someone who has not started KYC cannot upload at all', async () => {
    const err = await pgError(as(user(passenger), (c) => upload(c, kycPath(passenger))));
    expect(err.code).toBe(ERR.insufficientPrivilege);
  });

  it('a driver cannot see another driver\'s files; an admin sees everyone\'s', async () => {
    const theirs = kycPath(otherDriver);
    await sql('insert into storage.objects (bucket_id, name) values ($1, $2)', [BUCKET, theirs]);
    await as(user(driver), async (c) => {
      expect((await c.query('select 1 from storage.objects where name = $1', [theirs])).rowCount).toBe(0);
    });
    await as(user(admin), async (c) => {
      expect((await c.query('select 1 from storage.objects where name = $1', [theirs])).rowCount).toBe(1);
    });
    await as(user(passenger), async (c) => {
      expect((await c.query('select 1 from storage.objects where name = $1', [theirs])).rowCount).toBe(0);
    });
  });

  it('an uploaded file is never overwritten', async () => {
    await as(user(driver), async (c) => {
      const path = kycPath(driver);
      await upload(c, path);
      const updated = await c.query(`update storage.objects set metadata = '{"replaced": true}' where name = $1`, [path]);
      expect(updated.rowCount).toBe(0);
    });
  });

  it('a driver may delete an upload that never became a document, but not one that did', async () => {
    await as(user(driver), async (c) => {
      const unused = kycPath(driver);
      const used = kycPath(driver);
      await upload(c, unused);
      await upload(c, used);
      await addDocument(c, driver, 'photo', null, used);

      expect((await c.query('delete from storage.objects where name = $1', [unused])).rowCount).toBe(1);
      expect((await c.query('delete from storage.objects where name = $1', [used])).rowCount).toBe(0);
    });
  });
});

describe('uploading documents', () => {
  it('names each document the same way in the database messages and in the apps', async () => {
    const rows = await sql<{ doc_type: string; label: string }>(
      `select t::text as doc_type, private.kyc_doc_label(t) as label from unnest(enum_range(null::public.kyc_doc_type)) as t`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.doc_type, r.label]))).toEqual(
      Object.fromEntries(Object.entries(KYC_DOCS).map(([type, info]) => [type, info.label])),
    );
  });


  it('a document must point at a file in the driver\'s own folder', async () => {
    const err = await pgError(as(user(driver), (c) => addDocument(c, driver, 'photo', null, kycPath(otherDriver))));
    expect(err.constraint).toBe('driver_documents_path_in_own_folder');

    const sneaky = await pgError(as(user(driver), (c) => addDocument(c, driver, 'photo', null, `${driver}/../${otherDriver}/x.jpg`)));
    expect(sneaky.constraint).toBe('driver_documents_path_in_own_folder');
  });

  it('two documents cannot share one file', async () => {
    const path = kycPath(driver);
    const err = await pgError(
      as(user(driver), async (c) => {
        await addDocument(c, driver, 'photo', null, path);
        await addDocument(c, driver, 'police_verification', null, path);
      }),
    );
    expect(err.constraint).toBe('driver_documents_storage_path_key');
  });

  it('a licence, permit or insurance needs its expiry date', async () => {
    const err = await pgError(as(user(driver), (c) => addDocument(c, driver, 'driving_licence', null)));
    expect(err.code).toBe(RT001);
    expect(err.message).toBe('Driving licence needs its expiry date.');
  });

  it('a document that has already expired is refused', async () => {
    const err = await pgError(as(user(driver), (c) => addDocument(c, driver, 'driving_licence', '2020-01-01')));
    expect(err.code).toBe(RT001);
    expect(err.message).toBe('Driving licence has already expired. Upload the current one.');
  });

  /** Inserts one document as the driver with exactly these details, and returns the refusal, if any. */
  function addRaw(docType: string, details: { number?: string | null; expires?: string | null; issued?: string | null }) {
    return pgError(
      as(user(driver), (c) =>
        c.query(
          `insert into public.driver_documents (driver_id, doc_type, storage_path, doc_number, expires_on, issued_on)
           values ($1, $2, $3, $4, $5, $6)`,
          [driver, docType, kycPath(driver), details.number ?? null, details.expires ?? null, details.issued ?? null],
        ),
      ),
    ).then((e) => ({ code: e.code, message: e.message }));
  }

  it('a licence needs its number (D68)', async () => {
    for (const number of [null, '   ']) {
      expect(await addRaw('driving_licence', { number, expires: FUTURE })).toEqual({
        code: RT001,
        message: 'Enter the licence number printed on your driving licence.',
      });
    }
  });

  it('a police certificate needs the date it was issued, and not one in the future (D68)', async () => {
    expect(await addRaw('police_verification', {})).toEqual({ code: RT001, message: 'Police verification needs the date it was issued.' });
    expect(await addRaw('police_verification', { issued: '2999-01-01' })).toEqual({
      code: RT001,
      message: 'The issue date of the police verification cannot be in the future.',
    });
  });

  it('keeps the age limit for police certificates as a setting, 6 months to start with', async () => {
    const [row] = await sql<{ months: number }>('select police_verification_max_age_months as months from public.platform_settings');
    expect(row!.months).toBe(6);
    const err = await pgError(sql('update public.platform_settings set police_verification_max_age_months = 0'));
    expect(err.code).toBe(ERR.checkViolation);
  });
});

describe('sending KYC for review', () => {
  it('is refused until the licence, police verification and photo are uploaded', async () => {
    const err = await pgError(
      as(user(driver), async (c) => {
        await addDocument(c, driver, 'photo');
        await c.query(`update public.drivers set kyc_status = 'submitted' where user_id = $1`, [driver]);
      }),
    );
    expect(err.code).toBe(RT001);
    expect(err.message).toBe('Upload these before sending for review: Driving licence, Police verification.');
  });

  it('goes through once all three are uploaded', async () => {
    await as(user(driver), async (c) => {
      await uploadDriverDocs(c, driver);
      const { rows } = await c.query(
        `update public.drivers set kyc_status = 'submitted' where user_id = $1 returning kyc_status`,
        [driver],
      );
      expect(rows[0].kyc_status).toBe('submitted');
    });
  });

  it('a rejected document does not count as uploaded', async () => {
    const newcomer = await createDraftDriver('Rohit Sharma');
    const [doc] = await sql<{ id: string }>(
      `insert into public.driver_documents (driver_id, doc_type, storage_path, expires_on, status, review_note)
       values ($1, 'driving_licence', $2, $3, 'rejected', 'Blurred') returning id`,
      [newcomer, kycPath(newcomer), FUTURE],
    );
    expect(doc).toBeDefined();
    const err = await pgError(
      as(user(newcomer), async (c) => {
        await addDocument(c, newcomer, 'police_verification');
        await addDocument(c, newcomer, 'photo');
        await c.query(`update public.drivers set kyc_status = 'submitted' where user_id = $1`, [newcomer]);
      }),
    );
    expect(err.message).toBe('Upload these before sending for review: Driving licence.');
  });
});

describe('reviews', () => {
  it('an admin approves the documents and then the driver, and each step is in the audit log', async () => {
    const newcomer = await createDraftDriver('Rohit Sharma');
    await as(user(newcomer), (c) => uploadDriverDocs(c, newcomer), { commit: true });
    await as(user(newcomer), (c) => c.query(`update public.drivers set kyc_status = 'submitted' where user_id = $1`, [newcomer]), {
      commit: true,
    });

    await as(user(admin), async (c) => {
      await c.query(`update public.driver_documents set status = 'approved' where driver_id = $1`, [newcomer]);
      const { rows } = await c.query(
        `update public.drivers set kyc_status = 'approved' where user_id = $1 returning kyc_status, kyc_reviewed_by`,
        [newcomer],
      );
      expect(rows[0]).toEqual({ kyc_status: 'approved', kyc_reviewed_by: admin });

      const log = await c.query(
        `select actor_id, action, entity, after from public.audit_log
         where entity = 'drivers' and entity_id = $1 order by id`,
        [newcomer],
      );
      expect(log.rows).toEqual([
        { actor_id: newcomer, action: 'kyc.driver.submitted', entity: 'drivers', after: { status: 'submitted' } },
        { actor_id: admin, action: 'kyc.driver.approved', entity: 'drivers', after: { status: 'approved' } },
      ]);

      const docs = await c.query(
        `select l.actor_id, l.action from public.audit_log l
         join public.driver_documents d on d.id::text = l.entity_id
         where l.entity = 'driver_documents' and d.driver_id = $1`,
        [newcomer],
      );
      expect(docs.rows).toHaveLength(3);
      expect(docs.rows.every((r) => r.actor_id === admin && r.action === 'kyc.document.approved')).toBe(true);
    });
  });

  it('a rejection is logged without its reason, which is kept apart where it can be erased', async () => {
    const newcomer = await createDraftDriver('Rohit Sharma');
    const [doc] = await sql<{ id: string }>(
      `insert into public.driver_documents (driver_id, doc_type, storage_path) values ($1, 'photo', $2) returning id`,
      [newcomer, kycPath(newcomer)],
    );
    await as(user(admin), async (c) => {
      await c.query(`update public.driver_documents set status = 'rejected', review_note = 'Face not visible' where id = $1`, [doc!.id]);
      const { rows } = await c.query(
        `select l.actor_id, l.action, l.after, n.subject_id, n.note
         from public.audit_log l left join public.review_notes n on n.audit_id = l.id
         where l.entity_id = $1`,
        [doc!.id],
      );
      expect(rows).toEqual([
        { actor_id: admin, action: 'kyc.document.rejected', after: { status: 'rejected' }, subject_id: newcomer, note: 'Face not visible' },
      ]);
    });
  });

  it('a vehicle send-back keeps its reason against the driver', async () => {
    const approved = await createApprovedDriver('Kavita Bisht');
    const vehicle = await createVehicle(approved, { approve: false });
    await as(user(admin), async (c) => {
      await c.query(`update public.vehicles set status = 'rejected', review_note = 'RC photo is cut off' where id = $1`, [vehicle]);
      const { rows } = await c.query(
        `select l.after, n.subject_id, n.note
         from public.audit_log l join public.review_notes n on n.audit_id = l.id
         where l.entity = 'vehicles' and l.entity_id = $1`,
        [vehicle],
      );
      expect(rows).toEqual([{ after: { status: 'rejected' }, subject_id: approved, note: 'RC photo is cut off' }]);
    });
  });

  it('refuses an audit entry that carries anything but IDs, statuses and roles', async () => {
    for (const after of [{ email: 'someone@example.com' }, { status: 'approved', note: 'Name matches' }, ['+919999900001']]) {
      await expect(
        as(user(admin), (c) =>
          c.query(
            `insert into public.audit_log (actor_id, action, entity, entity_id, after) values ($1::uuid, 'test', 'profiles', $1::text, $2::jsonb)`,
            [admin, JSON.stringify(after)],
          ),
        ),
      ).rejects.toMatchObject({ code: '23514' });
    }
    await as(user(admin), (c) =>
      c.query(
        `insert into public.audit_log (actor_id, action, entity, entity_id, after) values ($1::uuid, 'test', 'profiles', $1::text, $2::jsonb)`,
        [admin, JSON.stringify({ status: 'approved' })],
      ),
    );
  });

  it('a rejected vehicle goes back to review when the driver uploads a new document for it', async () => {
    const approved = await createApprovedDriver('Suresh Rawat');
    const vehicle = await createVehicle(approved, { approve: false });
    await sql(`update public.vehicles set status = 'rejected', review_note = 'Permit is for another vehicle' where id = $1`, [vehicle]);

    await as(user(approved), async (c) => {
      await c.query(
        `insert into public.driver_documents (driver_id, vehicle_id, doc_type, storage_path, expires_on)
         values ($1, $2, 'permit', $3, $4)`,
        [approved, vehicle, kycPath(approved), FUTURE],
      );
      const { rows } = await c.query('select status, review_note from public.vehicles where id = $1', [vehicle]);
      expect(rows[0]).toEqual({ status: 'pending', review_note: null });
    });
  });

  it('a driver cannot read the audit log or the review reasons', async () => {
    await as(user(driver), async (c) => {
      expect((await c.query('select 1 from public.audit_log')).rowCount).toBe(0);
      expect((await c.query('select 1 from public.review_notes')).rowCount).toBe(0);
    });
  });

  it('nobody but the service role writes or removes review reasons', async () => {
    await expect(
      as(user(admin), (c) => c.query(`delete from public.review_notes`)),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      as(user(admin), (c) => c.query(`update public.review_notes set note = 'changed'`)),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
