import { EMERGENCY_NUMBERS, raiseSos, useAction, useSession } from '@routo/mobile';
import { BRAND } from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, Icon, ListRow, Screen, Stack, colors } from '@routo/ui';
import * as Location from 'expo-location';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { useDemo } from '../lib/demo.tsx';

/** How long to wait for a location fix before sending the SOS without one. */
const FIX_TIMEOUT_MS = 8_000;

/** The phone's position now, if allowed and quick; SOS never waits long for it. */
async function whereAmI(): Promise<{ lat: number; lng: number } | null> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), FIX_TIMEOUT_MS)),
    ]);
    return fix === null ? null : { lat: fix.coords.latitude, lng: fix.coords.longitude };
  } catch {
    return null;
  }
}

/**
 * SOS (D81): alerts the safety team with the passenger's position and trip, and
 * shows the emergency numbers to call. Location is asked for only here, in
 * the foreground (D42).
 */
export default function Sos() {
  const { client } = useSession();
  const { demoActive } = useDemo();
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const send = useAction();
  const [sent, setSent] = useState<{ located: boolean } | null>(null);

  return (
    <Screen>
      <Stack gap="lg">
        {sent === null ? (
          <Card>
            <Icon name="warning-outline" size="lg" color={colors.danger} />
            <AppText variant="title">Need help now?</AppText>
            <AppText tone="secondary">This alerts {BRAND.safetyTeam} at once, with your location and your trip. Then call for help below if you need it.</AppText>
            <ErrorBanner message={send.error} />
            <Button
              variant="danger"
              label="Send SOS now"
              busy={send.busy}
              onPress={() => {
                if (demoActive) {
                  setSent({ located: true });
                  return;
                }
                void send.run(async () => {
                  const at = await whereAmI();
                  await raiseSos(client, { bookingId: bookingId ?? null, lat: at?.lat ?? null, lng: at?.lng ?? null });
                  setSent({ located: at !== null });
                });
              }}
            />
          </Card>
        ) : (
          <Card soft>
            <Icon name="checkmark-circle-outline" size="lg" color={colors.accentInk} />
            <AppText variant="heading">{BRAND.safetyTeam} has been alerted</AppText>
            <AppText tone="secondary">
              {sent.located ? 'Your location was sent with it.' : 'Your location could not be found, so it was sent without it.'} If you are in danger, call
              112 now.
            </AppText>
          </Card>
        )}
        <Card>
          <AppText variant="heading">Call for help</AppText>
          {EMERGENCY_NUMBERS.map((n) => (
            <ListRow key={n.number} icon="call-outline" title={n.number} detail={n.label} onPress={() => void Linking.openURL(`tel:${n.number}`)} accessibilityHint="Calls this number" />
          ))}
        </Card>
      </Stack>
    </Screen>
  );
}
