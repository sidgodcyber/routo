import { useSession, useSignOut } from '@routo/mobile';
import { AccountScreen, LoadingScreen } from '@routo/ui';
import { useRouter } from 'expo-router';

export default function Profile() {
  const { account } = useSession();
  const { busy, onSignOut } = useSignOut();
  const router = useRouter();
  if (account === null) return <LoadingScreen />;
  return (
    <AccountScreen account={account} busy={busy} onEditProfile={() => router.push('/edit-profile')} onSignOut={onSignOut} />
  );
}
