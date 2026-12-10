import { useSession, useSignOut } from '@routo/mobile';
import { AccountScreen, Card, ListRow, LoadingScreen, Notice } from '@routo/ui';
import { type Href, useRouter } from 'expo-router';
import { Alert } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';

export default function Profile() {
  const { account: sessionAccount } = useSession();
  const { demoActive, account: demoAccount, exitDemo } = useDemo();
  const { busy, onSignOut } = useSignOut();
  const router = useRouter();
  const account = demoActive ? demoAccount : sessionAccount;
  if (account === null) return <LoadingScreen />;
  return (
    <AccountScreen
      account={account}
      busy={busy}
      onEditProfile={() =>
        demoActive ? Alert.alert('Demo mode', 'Profile editing needs a signed-in account.') : router.push('/edit-profile')
      }
      onSignOut={demoActive ? exitDemo : onSignOut}
    >
      {demoActive && <Notice icon="flask-outline">Demo mode: sample data, no server. Sign out below to leave it.</Notice>}
      <Card>
        <ListRow icon="ticket-outline" title="Bookings" detail="Upcoming and past rides" onPress={() => router.push('/my-rides')} />
        <ListRow
          icon="git-network-outline"
          title="Chain rides"
          detail="Browse multi-driver routes & requests"
          onPress={() => router.push('/chain' as Href)}
        />
        <ListRow
          icon="shield-checkmark-outline"
          title="Safety & SOS"
          detail="Emergency alerts and helpline numbers"
          onPress={() => router.push('/sos')}
        />
        <ListRow
          icon="chatbox-ellipses-outline"
          title="Your complaints"
          detail="Problems you reported, and our replies"
          onPress={() => router.push('/complaints' as Href)}
        />
        {__DEV__ && (
          // Phase 9 design previews: static screens, development builds only (D95).
          <ListRow
            icon="layers-outline"
            title="Design preview: connected journey"
            detail="Static sample layout"
            onPress={() => router.push('/preview/connected-journey')}
          />
        )}
      </Card>
    </AccountScreen>
  );
}
