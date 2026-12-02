import { BRAND, formatIndianMobile, formatRegistration, kycChecklist } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DocumentCard } from '../../../../../components/document-card.tsx';
import { ReviewButtons } from '../../../../../components/review-forms.tsx';
import { dateTime, waitingFor } from '../../../../../lib/format.ts';
import { History } from '../../../../../components/history.tsx';
import { fetchDriverReview, fetchHistory, fetchPoliceMaxAgeMonths, signedFileUrls } from '../../../../../lib/kyc-review.ts';
import { checkFiles } from '../../../../../lib/file-check.ts';
import { approvalSummary, earlierUploads } from '../../../../../lib/review-summary.ts';
import { requireAdmin } from '../../../../../lib/session.ts';
import { decideDriverAction } from '../../actions.ts';
import { KYC_PILL, VEHICLE_PILL } from '../../status.ts';

export const metadata: Metadata = { title: 'Driver review' };

const GENDER: Record<string, string> = { female: 'Female', male: 'Male', other: 'Other', undisclosed: 'Gender not given' };

/** Can this driver be approved, and which document is holding it back? */
export default async function DriverReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { client } = await requireAdmin();
  const driver = /^[0-9a-f-]{36}$/.test(id) ? await fetchDriverReview(client, id) : null;
  if (driver === null) notFound();

  const checklist = kycChecklist(driver.documents);
  const paths = checklist.flatMap((i) => (i.document === null ? [] : [i.document.storage_path]));
  const [urls, history, policeMaxAgeMonths] = await Promise.all([
    signedFileUrls(client, paths),
    fetchHistory(client, { entity: 'drivers', id: driver.userId, driverId: driver.userId }, driver.documents),
    fetchPoliceMaxAgeMonths(client),
  ]);
  // Each file's first bytes, so a damaged one cannot be approved (D70).
  const files = await checkFiles(urls, paths);
  const summary = approvalSummary(checklist);
  const pill = KYC_PILL[driver.status];

  return (
    <>
      <div className="crumbs">
        <Link href="/kyc">KYC review</Link>
        <span className="muted" aria-hidden="true">
          /
        </span>
        <h1>{driver.name}</h1>
        <span className={pill.className}>{pill.label}</span>
      </div>
      <p className="facts" style={{ marginBottom: 20 }}>
        <span className="num">{driver.phone === null ? 'No phone' : formatIndianMobile(driver.phone)}</span>
        <span>{driver.gender === null ? 'Gender not given' : GENDER[driver.gender]}</span>
        {driver.submittedAt !== null && (
          <span>
            Sent for review {dateTime(driver.submittedAt)}, {waitingFor(driver.submittedAt)} ago
          </span>
        )}
      </p>

      <section className="decision" aria-label="Decision">
        <div className="decision-state">
          <strong>{driver.status === 'submitted' ? summary.line : pill.label}</strong>
          <span className="muted">
            {driver.status === 'submitted'
              ? 'Approving lets this driver list trips once a vehicle of theirs is approved.'
              : driver.status === 'rejected' && driver.rejectionReason !== null
                ? `Sent back: ${driver.rejectionReason}`
                : driver.reviewedAt !== null
                  ? `Decided ${dateTime(driver.reviewedAt)}`
                  : 'The driver has not sent their documents for review yet.'}
          </span>
        </div>
        {driver.status === 'submitted' && (
          <div className="decision-actions">
            <ReviewButtons
              action={decideDriverAction}
              id={driver.userId}
              approveLabel="Approve driver"
              rejectLabel="Send back to driver"
              reasonLabel={`What should the driver fix? They will see this in ${BRAND.partnerName}.`}
              canApprove={summary.blocked === undefined}
              {...(summary.blocked !== undefined && { blockedReason: summary.blocked })}
              primary
            />
          </div>
        )}
      </section>

      <div className="documents">
        {checklist.map((item) => (
          <DocumentCard
            key={item.docType}
            item={item}
            url={item.document === null ? undefined : urls.get(item.document.storage_path)}
            file={item.document === null ? undefined : files.get(item.document.storage_path)}
            earlier={earlierUploads(driver.documents, item, null)}
            policeMaxAgeMonths={policeMaxAgeMonths}
          />
        ))}
      </div>

      <div className="below">
        <section aria-labelledby="vehicles-heading">
          <h2 id="vehicles-heading">Vehicles</h2>
          {driver.vehicles.length === 0 ? (
            <p className="empty-frame">No vehicle added yet.</p>
          ) : (
            <div>
              {driver.vehicles.map((v) => {
                const vp = VEHICLE_PILL[v.status];
                return (
                  <div className="list-row" key={v.id}>
                    <div>
                      <Link className="text-link mono" href={`/kyc/vehicles/${v.id}`}>
                        {formatRegistration(v.registration)}
                      </Link>
                      <div className="muted">{v.model}</div>
                    </div>
                    <span className={vp.className}>{vp.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        <History entries={history} />
      </div>
    </>
  );
}
