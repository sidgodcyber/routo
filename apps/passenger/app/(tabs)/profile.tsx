import { useSession, useSignOut } from '@routo/mobile';
import { AccountScreen, Card, ListRow, LoadingScreen } from '@routo/ui';
import { useRouter } from 'expo-router';

export default function Profile() {
  const { account } = useSession();
  const { busy, onSignOut } = useSignOut();
  const router = useRouter();
  if (account === null) return <LoadingScreen />;
  return (
    <AccountScreen account={account} busy={busy} onEditProfile={() => router.push('/edit-profile')} onSignOut={onSignOut}>
      <Card>
        <ListRow icon="ticket-outline" title="Bookings" detail="Upcoming and past rides" onPress={() => router.push('/my-rides')} />
        {__DEV__ && (
          // Phase 9 design previews: static screens, development builds only (D95).
          <ListRow
            icon="git-network-outline"
            title="Design preview: connected journey"
            detail="Phase 9, not bookable yet"
            onPress={() => router.push('/preview/connected-journey')}
          />
        )}
      </Card>
    </AccountScreen>
  );
}
