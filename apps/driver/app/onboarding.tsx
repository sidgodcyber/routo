import { BRAND } from '@routo/shared';
import { startKyc, useAction, useSession, useSignOut } from '@routo/mobile';
import { AppText, Button, Card, ErrorBanner, Screen, Stack } from '@routo/ui';
import { useDemo } from '../lib/demo.tsx';

/**
 * Signed in, but not a driver yet. Starting verification makes them one
 * (D18); the Trips tab then walks them through documents and a vehicle.
 */
export default function Onboarding() {
  const { client, userId, account, refreshAccount } = useSession();
  const { enterDemo } = useDemo();
  const signOut = useSignOut();
  const start = useAction();

  const onStart = () => {
    if (userId === null || account?.full_name == null) return;
    const name = account.full_name;
    // Once the account shows the driver role, the app moves to the tabs by itself.
    void start.run(async () => {
      await startKyc(client, userId, name);
      await refreshAccount();
    });
  };

  return (
    <Screen>
      <AppText variant="title">Become a {BRAND.partnerName}</AppText>
      <Card>
        <AppText>To list trips, {BRAND.name} needs to check your documents first:</AppText>
        <Stack gap="xs">
          <AppText tone="muted">• Driving licence, police verification and a photo of you</AppText>
          <AppText tone="muted">• For each vehicle: RC, permit and insurance (yellow plate only)</AppText>
        </Stack>
        <AppText variant="small" tone="muted">
          You can take photos of them with your phone. You can still book rides in the {BRAND.name} app with this account.
        </AppText>
        <ErrorBanner message={start.error} />
        <Button label="Start verification" onPress={onStart} busy={start.busy} />
      </Card>
      {__DEV__ && <Button label="Open demo mode (sample data)" variant="secondary" onPress={enterDemo} />}
      <Button label="Sign out" variant="quiet" onPress={signOut.onSignOut} busy={signOut.busy} />
    </Screen>
  );
}
