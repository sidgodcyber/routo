import { type VehicleRecord, useSession, useSignOut } from '@routo/mobile';
import { type KycDocument, KYC_DOCS, MIN_RATINGS_SHOWN, expiringSoon, formatIndianDate, formatRegistration, kycChecklist, ratingSummary } from '@routo/shared';
import { AccountScreen, AppText, Button, Card, ListRow, LoadingScreen, Notice, SectionHeader, StatusBadge } from '@routo/ui';
import { type Href, useRouter } from 'expo-router';
import { Alert } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';
import { KYC_STATUS, VEHICLE_STATUS } from '../../lib/labels.ts';
import { usePartnerData } from '../../lib/use-partner-data.ts';

const EXPIRES_SOON = { label: 'Expires soon', tone: 'waiting' } as const;

/** "Driving licence expires on 31/12/2026", for the first paper that lapses soon, or null. */
function expiryNote(documents: readonly KycDocument[], vehicleId: string | null): string | null {
  const [first] = expiringSoon(kycChecklist(documents, { vehicleId }));
  if (first?.document?.expires_on == null) return null;
  return `${KYC_DOCS[first.docType].label} expires on ${formatIndianDate(first.document.expires_on)}`;
}

/** Profile, then the driver's verification, then their vehicles, then Sign out (AccountScreen puts it last). */
export default function Profile() {
  const { account: sessionAccount } = useSession();
  const { demoActive, account: demoAccount, exitDemo } = useDemo();
  const { data } = usePartnerData();
  const { busy, onSignOut } = useSignOut();
  const router = useRouter();
  const account = demoActive ? demoAccount : sessionAccount;
  if (account === null) return <LoadingScreen />;

  const documents = data?.documents ?? [];
  const driverExpiry = expiryNote(documents, null);
  const kyc = data?.driver?.kyc_status;
  // An approved driver with a paper about to lapse sees that first; any other status matters more.
  const documentsBadge = kyc === undefined ? undefined : kyc === 'approved' && driverExpiry !== null ? EXPIRES_SOON : KYC_STATUS[kyc];

  return (
    <AccountScreen
      account={account}
      busy={demoActive ? false : busy}
      onEditProfile={() =>
        demoActive ? Alert.alert('Demo mode', 'Profile editing needs a signed-in account.') : router.push('/edit-profile')
      }
      onSignOut={demoActive ? exitDemo : onSignOut}
    >
      {demoActive && <Notice icon="flask-outline">Demo mode: sample data, no server. Sign out below to leave it.</Notice>}
      <SectionHeader title="Driver verification" />
      <Card>
        <ListRow
          icon="document-text-outline"
          title="Your documents"
          detail={driverExpiry ?? 'Licence, police verification, photo'}
          {...(documentsBadge !== undefined && { right: <StatusBadge {...documentsBadge} /> })}
          onPress={() => router.push('/documents')}
        />
        {data?.driver != null && (
          <ListRow
            icon="star-outline"
            title="Your rating"
            detail={
              ratingSummary(data.driver.rating_avg, data.driver.rating_count) ??
              `Shown to passengers after ${MIN_RATINGS_SHOWN} ratings. You have ${data.driver.rating_count}.`
            }
          />
        )}
      </Card>

      <SectionHeader title="Your vehicles" />
      <Card>
        {data !== null && data.vehicles.length === 0 && (
          <AppText tone="secondary">Add your first vehicle to start listing trips.</AppText>
        )}
        {data?.vehicles.map((v) => (
          <VehicleRow key={v.id} vehicle={v} documents={documents} onPress={() => router.push(`/vehicles/${v.id}` as Href)} />
        ))}
        {!demoActive && <Button label="Add a vehicle" variant="secondary" icon="add" onPress={() => router.push('/vehicles/new')} />}
      </Card>

      <Card>
        <ListRow
          icon="chatbox-ellipses-outline"
          title="Your complaints"
          detail="Problems you reported, and our replies"
          onPress={() => router.push('/complaints' as Href)}
        />
      </Card>
    </AccountScreen>
  );
}

/** Plate, model and seats, with the vehicle's status, or "Expires soon" when an approved vehicle's paper is lapsing. */
function VehicleRow({ vehicle, documents, onPress }: { vehicle: VehicleRecord; documents: readonly KycDocument[]; onPress: () => void }) {
  const expiry = expiryNote(documents, vehicle.id);
  const badge = vehicle.status === 'approved' && expiry !== null ? EXPIRES_SOON : VEHICLE_STATUS[vehicle.status];
  const summary = `${vehicle.make} ${vehicle.model} · ${vehicle.layout.passengerSeats} seats`;
  return (
    <ListRow
      icon="car-outline"
      title={formatRegistration(vehicle.registration_number)}
      detail={expiry === null ? summary : `${summary}\n${expiry}`}
      right={<StatusBadge {...badge} />}
      onPress={onPress}
    />
  );
}
