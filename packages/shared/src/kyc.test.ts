import { describe, expect, it } from 'vitest';
import {
  KYC_DOCS,
  type KycDocument,
  allApproved,
  formatIndianDate,
  formatRegistration,
  kycChecklist,
  kycFilePath,
  latestDocument,
  normaliseRegistration,
  parseDocumentForm,
  parseIndianDate,
  parseVehicleForm,
  partnerStage,
  readyToSubmit,
  addMonths,
  expiringSoon,
  policeCertificateAge,
  sniffKycFileType,
} from './kyc.ts';

const DRIVER = '7d1f4b55-0e47-4d8e-9a4c-3f9b8f2b1c11';
const VEHICLE = 'a3c2e7d0-4c1b-4f63-8f22-6e7a9b0c5d44';
const TODAY = '2026-12-01';

let n = 0;
function doc(partial: Partial<KycDocument> & Pick<KycDocument, 'doc_type'>): KycDocument {
  n += 1;
  return {
    id: `doc-${n}`,
    vehicle_id: null,
    storage_path: `${DRIVER}/file-${n}.jpg`,
    doc_number: null,
    expires_on: null,
    issued_on: null,
    status: 'pending',
    review_note: null,
    created_at: `2026-11-${String(10 + n).padStart(2, '0')}T10:00:00Z`,
    ...partial,
  };
}

describe('KYC files', () => {
  it('go in the driver\'s own folder under a fresh name', () => {
    expect(kycFilePath(DRIVER, 'f00d', 'image/jpeg')).toBe(`${DRIVER}/f00d.jpg`);
    expect(kycFilePath(DRIVER, 'f00d', 'application/pdf')).toBe(`${DRIVER}/f00d.pdf`);
  });

  it('documents that lapse ask for an expiry date', () => {
    const lapsing = Object.entries(KYC_DOCS).filter(([, info]) => info.needsExpiry).map(([type]) => type);
    expect(lapsing).toEqual(['driving_licence', 'permit', 'insurance']);
  });
});

describe('the KYC checklist', () => {
  it('lists the driver\'s three documents as missing to start with', () => {
    const list = kycChecklist([], { today: TODAY });
    expect(list.map((i) => [i.docType, i.state])).toEqual([
      ['driving_licence', 'missing'],
      ['police_verification', 'missing'],
      ['photo', 'missing'],
    ]);
    expect(readyToSubmit(list)).toBe(false);
  });

  it('judges each document by its latest upload', () => {
    const rejected = doc({ doc_type: 'photo', status: 'rejected', review_note: 'Too dark' });
    const reupload = doc({ doc_type: 'photo' });
    expect(latestDocument([reupload, rejected], 'photo', null)).toBe(reupload);
    const list = kycChecklist([rejected, reupload], { today: TODAY });
    expect(list.find((i) => i.docType === 'photo')?.state).toBe('pending');
  });

  it('is ready to submit when everything is uploaded and nothing is rejected or lapsed', () => {
    const docs = [
      doc({ doc_type: 'driving_licence', expires_on: '2030-01-01' }),
      doc({ doc_type: 'police_verification', status: 'approved' }),
      doc({ doc_type: 'photo' }),
    ];
    expect(readyToSubmit(kycChecklist(docs, { today: TODAY }))).toBe(true);
    expect(allApproved(kycChecklist(docs, { today: TODAY }))).toBe(false);

    const lapsed = [...docs, doc({ doc_type: 'driving_licence', expires_on: '2026-11-30' })];
    const list = kycChecklist(lapsed, { today: TODAY });
    expect(list[0]?.state).toBe('expired');
    expect(readyToSubmit(list)).toBe(false);
  });

  it('keeps vehicle documents apart from the driver\'s', () => {
    const docs = [
      doc({ doc_type: 'vehicle_rc', vehicle_id: VEHICLE, status: 'approved' }),
      doc({ doc_type: 'permit', vehicle_id: VEHICLE, status: 'approved', expires_on: '2028-01-01' }),
      doc({ doc_type: 'insurance', vehicle_id: VEHICLE, status: 'approved', expires_on: '2027-06-01' }),
    ];
    expect(allApproved(kycChecklist(docs, { vehicleId: VEHICLE, today: TODAY }))).toBe(true);
    expect(kycChecklist(docs, { today: TODAY }).every((i) => i.state === 'missing')).toBe(true);
    expect(kycChecklist(docs, { vehicleId: 'another', today: TODAY }).every((i) => i.state === 'missing')).toBe(true);
  });
});

describe('documents that expire soon', () => {
  it('flags a document lapsing within 30 days, but not one already lapsed or far off', () => {
    const docs = [
      doc({ doc_type: 'driving_licence', status: 'approved', expires_on: '2026-12-31' }),
      doc({ doc_type: 'police_verification', status: 'approved' }),
      doc({ doc_type: 'photo', status: 'approved' }),
    ];
    const soon = expiringSoon(kycChecklist(docs, { today: TODAY }), { today: TODAY });
    expect(soon.map((i) => i.docType)).toEqual(['driving_licence']);

    const later = [doc({ doc_type: 'driving_licence', status: 'approved', expires_on: '2027-01-01' })];
    expect(expiringSoon(kycChecklist(later, { today: TODAY }), { today: TODAY })).toEqual([]);

    const lapsed = [doc({ doc_type: 'driving_licence', status: 'approved', expires_on: '2026-11-30' })];
    expect(expiringSoon(kycChecklist(lapsed, { today: TODAY }), { today: TODAY })).toEqual([]);
  });

  it('counts the last day itself as soon', () => {
    const edge = [doc({ doc_type: 'insurance', vehicle_id: VEHICLE, expires_on: '2026-12-31' })];
    const list = kycChecklist(edge, { vehicleId: VEHICLE, today: TODAY });
    expect(expiringSoon(list, { today: TODAY }).map((i) => i.docType)).toEqual(['insurance']);
  });
});

describe('where a driver stands in Routo Partner', () => {
  it('follows KYC first, then vehicles', () => {
    expect(partnerStage(null, [])).toEqual({ stage: 'documents', rejected: false });
    expect(partnerStage('draft', [])).toEqual({ stage: 'documents', rejected: false });
    expect(partnerStage('rejected', [])).toEqual({ stage: 'documents', rejected: true });
    expect(partnerStage('submitted', [{ status: 'approved' }])).toEqual({ stage: 'in-review' });
    expect(partnerStage('suspended', [{ status: 'approved' }])).toEqual({ stage: 'suspended' });
    expect(partnerStage('approved', [])).toEqual({ stage: 'add-vehicle' });
    expect(partnerStage('approved', [{ status: 'pending' }])).toEqual({ stage: 'vehicle-in-review' });
    expect(partnerStage('approved', [{ status: 'pending' }, { status: 'approved' }])).toEqual({ stage: 'ready' });
    expect(partnerStage('approved', [{ status: 'suspended' }])).toEqual({ stage: 'add-vehicle' });
  });
});

describe('the document form', () => {
  it('reads Indian dates', () => {
    expect(parseIndianDate('31/12/2030')).toBe('2030-12-31');
    expect(parseIndianDate('1-2-2030')).toBe('2030-02-01');
    expect(parseIndianDate('29/02/2027')).toBeNull();
    expect(parseIndianDate('2030-12-31')).toBeNull();
    expect(formatIndianDate('2030-12-31')).toBe('31/12/2030');
  });

  const form = (docNumber: string, expiresOn: string, issuedOn = '') => ({ docNumber, expiresOn, issuedOn });

  it('asks for the number and expiry of a licence and refuses one that has lapsed', () => {
    expect(parseDocumentForm('driving_licence', form('', ''), TODAY)).toEqual({
      ok: false,
      errors: { docNumber: 'Enter the licence number', expiresOn: 'Enter the expiry date' },
    });
    expect(parseDocumentForm('driving_licence', form('UK04 20190012345', '30/11/2026'), TODAY)).toEqual({
      ok: false,
      errors: { expiresOn: 'This has expired. Upload the current one.' },
    });
    expect(parseDocumentForm('driving_licence', form(' uk04 2019 0001234 ', '01/12/2026'), TODAY)).toEqual({
      ok: true,
      form: { docNumber: 'UK04 2019 0001234', expiresOn: '2026-12-01', issuedOn: null },
    });
  });

  it('accepts licence numbers as printed, old and new, but not something else', () => {
    for (const number of ['UK04 20190012345', 'DL-0420110149646', 'MH12/2008/0012345', 'UA0420090012345']) {
      expect(parseDocumentForm('driving_licence', form(number, '01/12/2030'), TODAY).ok, number).toBe(true);
    }
    for (const number of ['12345678', 'UK04', 'licence']) {
      expect(parseDocumentForm('driving_licence', form(number, '01/12/2030'), TODAY), number).toEqual({
        ok: false,
        errors: { docNumber: 'Enter it as printed, such as UK04 20190012345' },
      });
    }
  });

  it('asks when a police certificate was issued, and not in the future', () => {
    expect(parseDocumentForm('police_verification', form('', ''), TODAY)).toEqual({
      ok: false,
      errors: { issuedOn: 'Enter the date it was issued' },
    });
    expect(parseDocumentForm('police_verification', form('', '', '02/12/2026'), TODAY)).toEqual({
      ok: false,
      errors: { issuedOn: 'This date is in the future' },
    });
    expect(parseDocumentForm('police_verification', form('', '', '15/06/2026'), TODAY)).toEqual({
      ok: true,
      form: { docNumber: null, expiresOn: null, issuedOn: '2026-06-15' },
    });
  });

  it('needs nothing typed for a photo, which is taken with the front camera only', () => {
    expect(parseDocumentForm('photo', form('ignored', ''), TODAY)).toEqual({
      ok: true,
      form: { docNumber: null, expiresOn: null, issuedOn: null },
    });
    expect(Object.entries(KYC_DOCS).filter(([, info]) => info.selfie).map(([type]) => type)).toEqual(['photo']);
  });
});

describe('police certificate age', () => {
  it('counts whole months and flags one older than the setting', () => {
    expect(policeCertificateAge('2026-06-01', 6, TODAY)).toEqual({ tooOld: false, text: 'Issued 01/06/2026, 6 months ago' });
    expect(policeCertificateAge('2026-05-31', 6, TODAY)).toEqual({
      tooOld: true,
      text: 'Issued 31/05/2026, 6 months ago: older than the 6 months allowed',
    });
    expect(policeCertificateAge('2026-11-20', 6, TODAY)).toEqual({ tooOld: false, text: 'Issued 20/11/2026, less than a month ago' });
    expect(policeCertificateAge(null, 6, TODAY)).toEqual({ tooOld: true, text: 'Issue date not given' });
  });

  it('moves dates by months without overflowing short months', () => {
    expect(addMonths('2026-05-31', -3)).toBe('2026-02-28');
    expect(addMonths('2026-12-01', -6)).toBe('2026-06-01');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });
});

describe('sniffKycFileType', () => {
  const bytes = (...b: number[]) => new Uint8Array(b);
  const text = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
  it('tells real photos and PDFs from anything else', () => {
    expect(sniffKycFileType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10))).toBe('image/jpeg');
    expect(sniffKycFileType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png');
    expect(sniffKycFileType(text('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffKycFileType(text('%PDF-1.7'))).toBe('application/pdf');
  });

  it('refuses what a phone uploaded when it could not read the photo', () => {
    expect(sniffKycFileType(text('File not found'))).toBeNull();
    expect(sniffKycFileType(new Uint8Array())).toBeNull();
  });
});

describe('the vehicle form', () => {
  const valid = {
    registration: 'uk 04 ta-1234',
    make: ' Toyota ',
    model: 'Innova Crysta',
    colour: 'White',
    year: '2022',
    layout: 'suv_6_bench',
    hasAc: true,
  };

  it('stores the registration number the way the database does', () => {
    expect(normaliseRegistration('uk 04 ta-1234')).toBe('UK04TA1234');
    expect(formatRegistration('UK04TA1234')).toBe('UK 04 TA 1234');
    expect(formatRegistration('22BH1234AA')).toBe('22 BH 1234 AA');
    expect(parseVehicleForm(valid, 2026)).toEqual({
      ok: true,
      form: {
        registration_number: 'UK04TA1234',
        make: 'Toyota',
        model: 'Innova Crysta',
        color: 'White',
        year: 2022,
        layout_code: 'suv_6_bench',
        has_ac: true,
      },
    });
  });

  it('accepts BH-series plates', () => {
    const result = parseVehicleForm({ ...valid, registration: '22 BH 1234 AA' }, 2026);
    expect(result.ok && result.form.registration_number).toBe('22BH1234AA');
  });

  it('says what is wrong next to each field', () => {
    expect(
      parseVehicleForm({ ...valid, registration: 'TAXI', make: 'T', year: '1999', layout: undefined }, 2026),
    ).toEqual({
      ok: false,
      errors: {
        registration: 'Enter it as on the number plate, like UK 04 TA 1234',
        make: 'Enter at least 2 letters',
        year: 'Enter a year between 2000 and 2027',
        layout: 'Choose one',
      },
    });
  });

  it('leaves colour and year optional', () => {
    const result = parseVehicleForm({ ...valid, colour: ' ', year: '' }, 2026);
    expect(result.ok && [result.form.color, result.form.year]).toEqual([null, null]);
  });
});
