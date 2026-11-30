import { useSignOut } from '@routo/mobile';
import { AppText, Button, Card, Screen, Stack } from '@routo/ui';

/**
 * Signed in, but not a driver yet. Starting KYC makes them one (D18); the KYC
 * screens arrive in Phase 3.
 */
export default function Onboarding() {
  const { busy, onSignOut } = useSignOut();
  return (
    <Screen>
      <AppText variant="title">Become a Routo Partner</AppText>
      <Card>
        <AppText>To list trips, Routo needs to check your documents first:</AppText>
        <Stack gap="xs">
          <AppText tone="muted">• Driving licence, police verification and a photo of you</AppText>
          <AppText tone="muted">• For each vehicle: RC, permit and insurance (yellow plate only)</AppText>
        </Stack>
        <AppText variant="small" tone="muted">
          Document upload opens in the next update. You can still book rides in the Routo app with this account.
        </AppText>
        <Button label="Start verification" onPress={() => {}} disabled />
      </Card>
      <Button label="Sign out" variant="quiet" onPress={onSignOut} busy={busy} />
    </Screen>
  );
}
