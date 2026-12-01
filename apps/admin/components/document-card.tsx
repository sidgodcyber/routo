import { type ChecklistItem, DEFAULT_PLATFORM_SETTINGS, KYC_DOCS, policeCertificateAge } from '@routo/shared';
import { reviewDocumentAction } from '../app/(ops)/kyc/actions.ts';
import { dateTime, validity } from '../lib/format.ts';
import { type FileCheck, UNREADABLE_NOTE } from '../lib/file-check.ts';
import { DocumentImage } from './document-image.tsx';
import { ReviewButtons } from './review-forms.tsx';

const STATE_PILL: Record<ChecklistItem['state'], { label: string; className: string }> = {
  missing: { label: 'Not uploaded', className: 'pill' },
  pending: { label: 'To review', className: 'pill warn' },
  approved: { label: 'Approved', className: 'pill pos' },
  rejected: { label: 'Rejected', className: 'pill neg' },
  expired: { label: 'Expired', className: 'pill neg' },
};

/**
 * One required document as the reviewer needs it: the photo, large, beside
 * what was typed for it (number, expiry and time left), and the decision.
 * Earlier uploads of the same document are counted, not shown.
 */
export function DocumentCard({
  item,
  url,
  earlier,
  policeMaxAgeMonths = DEFAULT_PLATFORM_SETTINGS.policeVerificationMaxAgeMonths,
  file,
}: {
  item: ChecklistItem;
  /** A link that works for a few minutes, or undefined when there is no file. */
  url: string | undefined;
  earlier: number;
  /** platform_settings.police_verification_max_age_months (D68); only police certificates use it. */
  policeMaxAgeMonths?: number;
  /** What the server found in the file's first bytes (D70). */
  file: FileCheck | undefined;
}) {
  const info = KYC_DOCS[item.docType];
  const doc = item.document;
  const pill = STATE_PILL[item.state];
  const valid = validity(doc?.expires_on ?? null);
  const isPdf = doc?.storage_path.endsWith('.pdf') ?? false;
  const age = doc !== null && info.needsIssueDate ? policeCertificateAge(doc.issued_on, policeMaxAgeMonths) : null;

  return (
    <article className="doc" aria-labelledby={`doc-${item.docType}`}>
      {doc === null ? (
        <div className="doc-picture empty">The driver has not uploaded this yet.</div>
      ) : url === undefined ? (
        <div className="doc-picture file">This file could not be opened. Reload the page.</div>
      ) : file !== undefined && !file.readable ? (
        <div className="doc-picture file" role="alert">
          <p>
            <strong>{file.reason}</strong>
            <br />
            {item.state === 'pending' ? UNREADABLE_NOTE : 'Ask the driver to upload it again.'}
          </p>
        </div>
      ) : isPdf ? (
        <a className="doc-picture file text-link" href={url} target="_blank" rel="noreferrer noopener">
          Open the PDF in a new tab
        </a>
      ) : (
        <DocumentImage url={url} alt={`${info.label} uploaded by the driver`} />
      )}
      <div className="doc-body">
        <div className="doc-head">
          <h2 id={`doc-${item.docType}`}>{info.label}</h2>
          <span className={pill.className}>{pill.label}</span>
        </div>
        {doc !== null && (
          <div className="doc-facts">
            {info.numberLabel !== null && (
              <div>
                <span className="muted">{info.numberLabel}: </span>
                {doc.doc_number === null ? <span className="muted">—</span> : <span className="mono">{doc.doc_number}</span>}
              </div>
            )}
            {valid !== null && <div className={valid.soon ? 'soon' : undefined}>{valid.text}</div>}
            {age !== null && (
              <div className={age.tooOld ? 'soon' : undefined}>
                {age.text}
                {age.tooOld && <span className="pill warn">Check the date</span>}
              </div>
            )}
            <div className="muted">
              Uploaded {dateTime(doc.created_at)}
              {earlier > 0 && ` · ${earlier} earlier ${earlier === 1 ? 'upload' : 'uploads'}`}
            </div>
          </div>
        )}
        {item.state === 'rejected' && doc?.review_note && <p className="doc-note">Sent back: {doc.review_note}</p>}
        {doc !== null && item.state === 'pending' && (
          <div className="doc-actions">
            <ReviewButtons
              action={reviewDocumentAction}
              id={doc.id}
              approveLabel="Approve"
              rejectLabel="Reject"
              reasonLabel={`What is wrong with this ${info.label.toLowerCase()}?`}
              canApprove={file?.readable !== false}
              blockedReason={file !== undefined && !file.readable ? `${file.reason} ${UNREADABLE_NOTE}` : undefined}
            />
          </div>
        )}
      </div>
    </article>
  );
}
