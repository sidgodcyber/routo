import { submitKyc, useAction, useSession } from '@routo/mobile';
import { BRAND, kycChecklist, readyToSubmit } from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, LoadingScreen, Screen, StatusBadge } from '@routo/ui';
import { type Href, useRouter } from 'expo-router';
import { Alert } from 'react-native';
import { DocumentChecklist } from '../components/document-checklist.tsx';
import { useDemo } from '../lib/demo.tsx';
import { KYC_STATUS } from '../lib/labels.ts';
import { usePartnerData } from '../lib/use-partner-data.ts';

/** The driver's own three documents, and sending them for review. */
export default function Documents() {
  const { client, userId } = useSession();
  const { demoActive } = useDemo();
  const { data, error, reload } = usePartnerData();
  const submit = useAction();
  const router = useRouter();

  if (data === null || data.driver === null) {
    return error === null ? <LoadingScreen /> : (
      <Screen>
        <ErrorBanner message={error} />
      </Screen>
    );
  }

  const status = data.driver.kyc_status;
  const checklist = kycChecklist(data.documents);
  const canSubmit = (status === 'draft' || status === 'rejected') && readyToSubmit(checklist);

  const onSubmit = () => {
    if (demoActive || userId === null) return;
    void submit.run(async () => {
      await submitKyc(client, userId);
      await reload();
    });
  };

  return (
    <Screen>
      <Card>
        <StatusBadge {...KYC_STATUS[status]} />
        {status === 'rejected' && data.driver.kyc_rejection_reason !== null && (
          <AppText>{BRAND.name} says: {data.driver.kyc_rejection_reason}</AppText>
        )}
        <AppText tone="muted">
          {status === 'submitted'
            ? `${BRAND.name} is checking these. You will see the result here.`
            : status === 'approved'
              ? 'You are verified. Keep these up to date: a trip cannot be listed after a document expires.'
              : 'Upload all three, then send them for review.'}
        </AppText>
      </Card>

      <Card>
        <DocumentChecklist
          items={checklist}
          onUpload={(item) =>
            demoActive
              ? Alert.alert('Demo mode', 'Uploading documents needs a signed-in driver account.')
              : router.push(`/upload?docType=${item.docType}` as Href)
          }
        />
      </Card>

      <ErrorBanner message={submit.error ?? error} />
      {(status === 'draft' || status === 'rejected') && (
        <Button
          label={status === 'rejected' ? 'Send for review again' : 'Send for review'}
          onPress={onSubmit}
          busy={submit.busy}
          disabled={!canSubmit}
        />
      )}
      {(status === 'draft' || status === 'rejected') && !readyToSubmit(checklist) && (
        <AppText variant="small" tone="muted" center>
          Upload every document first. Any marked "Upload again" or "Expired" needs a new photo.
        </AppText>
      )}
    </Screen>
  );
}
