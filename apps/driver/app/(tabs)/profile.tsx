import { useSession, useSignOut } from '@routo/mobile';
import { AccountScreen, LoadingScreen } from '@routo/ui';
import { useRouter } from 'expo-router';

const KYC_LABELS: Record<string, string> = {
  draft: 'not submitted yet',
  submitted: 'submitted, waiting for review',
  approved: 'approved',
  rejected: 'needs changes',
  suspended: 'suspended',
};

export default function Profile() {
  const { account } = useSession();
  const { busy, onSignOut } = useSignOut();
  const router = useRouter();
  if (account === null) return <LoadingScreen />;
  const kyc = account.driver_kyc_status;
  return (
    <AccountScreen
      account={account}
      note={kyc === null ? undefined : `Verification: ${KYC_LABELS[kyc] ?? kyc}`}
      busy={busy}
      onEditProfile={() => router.push('/edit-profile')}
      onSignOut={onSignOut}
    />
  );
}
