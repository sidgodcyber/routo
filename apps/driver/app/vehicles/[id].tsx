import { BRAND, formatRegistration, kycChecklist } from '@routo/shared';
import { AppText, Card, ErrorBanner, LoadingScreen, MessageScreen, Row, Screen, StatusBadge } from '@routo/ui';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { Alert } from 'react-native';
import { DocumentChecklist } from '../../components/document-checklist.tsx';
import { useDemo } from '../../lib/demo.tsx';
import { VEHICLE_STATUS } from '../../lib/labels.ts';
import { usePartnerData } from '../../lib/use-partner-data.ts';

/** One vehicle: its details, its review status and its three papers. */
export default function Vehicle() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error } = usePartnerData();
  const { demoActive } = useDemo();
  const router = useRouter();

  if (data === null) {
    return error === null ? <LoadingScreen /> : (
      <Screen>
        <ErrorBanner message={error} />
      </Screen>
    );
  }
  const vehicle = data.vehicles.find((v) => v.id === id);
  if (vehicle === undefined) return <MessageScreen title="Vehicle not found" body="Go back and choose one of your vehicles." />;

  const checklist = kycChecklist(data.documents, { vehicleId: vehicle.id });
  const status = VEHICLE_STATUS[vehicle.status];

  return (
    <Screen>
      <Card>
        <AppText variant="heading">{formatRegistration(vehicle.registration_number)}</AppText>
        <StatusBadge {...status} />
        {vehicle.status === 'rejected' && vehicle.review_note !== null && (
          <AppText>{BRAND.name} says: {vehicle.review_note}. Upload the corrected papers and it goes back for review.</AppText>
        )}
        <Row label="Vehicle" value={[vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(' · ')} />
        <Row label="Seats" value={vehicle.layout.name} />
        {vehicle.year !== null && <Row label="Year" value={String(vehicle.year)} />}
        <Row label="Air conditioning" value={vehicle.has_ac ? 'Yes' : 'No'} />
      </Card>
      <Card>
        <AppText variant="label">Papers</AppText>
        <DocumentChecklist
          items={checklist}
          onUpload={(item) =>
            demoActive
              ? Alert.alert('Demo mode', 'Uploading papers needs a signed-in driver account.')
              : router.push(`/upload?docType=${item.docType}&vehicleId=${vehicle.id}` as Href)
          }
        />
      </Card>
      <ErrorBanner message={error} />
    </Screen>
  );
}
