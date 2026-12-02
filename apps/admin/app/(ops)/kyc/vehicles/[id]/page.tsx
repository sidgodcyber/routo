import { BRAND, formatRegistration, kycChecklist } from '@routo/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DocumentCard } from '../../../../../components/document-card.tsx';
import { History } from '../../../../../components/history.tsx';
import { ReviewButtons } from '../../../../../components/review-forms.tsx';
import { fetchHistory, fetchVehicleReview, signedFileUrls } from '../../../../../lib/kyc-review.ts';
import { checkFiles } from '../../../../../lib/file-check.ts';
import { approvalSummary, earlierUploads } from '../../../../../lib/review-summary.ts';
import { requireAdmin } from '../../../../../lib/session.ts';
import { decideVehicleAction } from '../../actions.ts';
import { KYC_PILL, VEHICLE_PILL } from '../../status.ts';

export const metadata: Metadata = { title: 'Vehicle review' };

/** Can this vehicle be approved: are its RC, permit and insurance in order, and is it the vehicle on them? */
export default async function VehicleReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { client } = await requireAdmin();
  const vehicle = /^[0-9a-f-]{36}$/.test(id) ? await fetchVehicleReview(client, id) : null;
  if (vehicle === null) notFound();

  const checklist = kycChecklist(vehicle.documents, { vehicleId: vehicle.id });
  const paths = checklist.flatMap((i) => (i.document === null ? [] : [i.document.storage_path]));
  const [urls, history] = await Promise.all([
    signedFileUrls(client, paths),
    fetchHistory(client, { entity: 'vehicles', id: vehicle.id, driverId: vehicle.driver.userId }, vehicle.documents),
  ]);
  // Each file's first bytes, so a damaged one cannot be approved (D70).
  const files = await checkFiles(urls, paths);
  const summary = approvalSummary(checklist);
  const pill = VEHICLE_PILL[vehicle.status];
  const driverPill = KYC_PILL[vehicle.driver.status];
  const registration = formatRegistration(vehicle.registration);

  return (
    <>
      <div className="crumbs">
        <Link href="/kyc?tab=vehicles">KYC review</Link>
        <span className="muted" aria-hidden="true">
          /
        </span>
        <h1 className="mono">{registration}</h1>
        <span className={pill.className}>{pill.label}</span>
      </div>
      <p className="facts" style={{ marginBottom: 20 }}>
        <span>{[vehicle.make, vehicle.model, vehicle.color, vehicle.year].filter((x) => x !== null).join(' · ')}</span>
        <span>{vehicle.layoutName}</span>
        <span>{vehicle.hasAc ? 'Air conditioned' : 'No air conditioning'}</span>
      </p>

      <section className="decision" aria-label="Decision">
        <div className="decision-state">
          <strong>{vehicle.status === 'pending' ? summary.line : pill.label}</strong>
          <span className="muted">
            {vehicle.status === 'pending'
              ? `Check that the RC, permit and insurance all name ${registration}, and that the plate is commercial (yellow).`
              : vehicle.status === 'rejected' && vehicle.reviewNote !== null
                ? `Sent back: ${vehicle.reviewNote}`
                : 'Decided. A new upload from the driver puts a sent-back vehicle back in review.'}
          </span>
        </div>
        {vehicle.status === 'pending' && (
          <div className="decision-actions">
            <ReviewButtons
              action={decideVehicleAction}
              id={vehicle.id}
              approveLabel="Approve vehicle"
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
            earlier={earlierUploads(vehicle.documents, item, vehicle.id)}
          />
        ))}
      </div>

      <div className="below">
        <section aria-labelledby="driver-heading">
          <h2 id="driver-heading">Driver</h2>
          <div className="list-row">
            <div>
              <Link className="text-link" href={`/kyc/drivers/${vehicle.driver.userId}`}>
                {vehicle.driver.name}
              </Link>
              <div className="muted">
                {vehicle.driver.status === 'approved'
                  ? 'Verified, so this vehicle can be listed once approved.'
                  : 'Not verified yet: this vehicle cannot be listed until the driver is approved too.'}
              </div>
            </div>
            <span className={driverPill.className}>{driverPill.label}</span>
          </div>
        </section>
        <History entries={history} />
      </div>
    </>
  );
}
