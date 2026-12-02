import { useSession, useSignOut } from '@routo/mobile';
import { formatRegistration } from '@routo/shared';
import { AccountScreen, Button, Card, ListRow, LoadingScreen, StatusBadge } from '@routo/ui';
import { type Href, useRouter } from 'expo-router';
import { KYC_STATUS, VEHICLE_STATUS } from '../../lib/labels.ts';
import { usePartnerData } from '../../lib/use-partner-data.ts';

export default function Profile() {
  const { account } = useSession();
  const { data } = usePartnerData();
  const { busy, onSignOut } = useSignOut();
  const router = useRouter();
  if (account === null) return <LoadingScreen />;

  return (
    <AccountScreen account={account} busy={busy} onEditProfile={() => router.push('/edit-profile')} onSignOut={onSignOut}>
      <Card>
        <ListRow
          icon="document-text-outline"
          title="Your documents"
          detail="Licence, police verification, photo"
          {...(data?.driver != null && { right: <StatusBadge {...KYC_STATUS[data.driver.kyc_status]} /> })}
          onPress={() => router.push('/documents')}
        />
        {data?.vehicles.map((v) => (
          <ListRow
            key={v.id}
            icon="car-outline"
            title={formatRegistration(v.registration_number)}
            detail={v.model}
            right={<StatusBadge {...VEHICLE_STATUS[v.status]} />}
            onPress={() => router.push(`/vehicles/${v.id}` as Href)}
          />
        ))}
        <Button label="Add a vehicle" variant="secondary" onPress={() => router.push('/vehicles/new')} />
      </Card>
    </AccountScreen>
  );
}
