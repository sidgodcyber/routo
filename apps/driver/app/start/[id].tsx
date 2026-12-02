import { BRAND } from '@routo/shared';
import { startTrip, uploadSelfie, useAction, useSession } from '@routo/mobile';
import { AppText, Button, Card, ErrorBanner, Screen, Stack, colors, radius } from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { type PickedPhoto, takePhoto } from '../../lib/pick-photo.ts';
import { askForTrackingPermission, canTrackHere, startTracking } from '../../lib/tracking.ts';

/**
 * Starting a trip (D78): a selfie taken now with the front camera, then the
 * trip starts and the phone begins sharing its location with passengers.
 */
export default function StartTrip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client, userId } = useSession();
  const router = useRouter();
  const action = useAction();
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  const start = () =>
    void action
      .run(async () => {
        if (userId === null || photo === null) return;
        // Location first: a driver who refuses it finds out before the trip has started.
        await askForTrackingPermission();
        const path = await uploadSelfie(client, userId, id, photo.body);
        await startTrip(client, id, path);
        await startTracking(id);
      })
      .then((ok) => ok && router.back());

  return (
    <Screen>
      <Stack gap="lg">
        <AppText variant="title">Start trip</AppText>
        {!canTrackHere() && (
          <ErrorBanner message={`This is Expo Go, which cannot share location in the background. Install the ${BRAND.partnerName} development build to start trips.`} />
        )}
        <Card>
          <AppText variant="label">1. A selfie, now</AppText>
          <AppText tone="muted">So {BRAND.name} knows the verified driver is at the wheel. Face the camera in good light.</AppText>
          {photo !== null && <Image source={{ uri: photo.uri }} style={styles.selfie} accessibilityLabel="Your selfie" />}
          <Button
            label={photo === null ? 'Take a selfie' : 'Take it again'}
            variant={photo === null ? 'primary' : 'secondary'}
            onPress={() => {
              setPickError(null);
              void takePhoto(true).then((r) => (r.ok ? setPhoto(r.photo) : r.message !== null && setPickError(r.message)));
            }}
          />
          <ErrorBanner message={pickError} />
        </Card>
        <Card>
          <AppText variant="label">2. Share your location</AppText>
          <AppText tone="muted">
            Passengers and their families follow the car until you end the trip. Android shows a notification while it is shared. When asked, choose
            &quot;Allow all the time&quot;.
          </AppText>
        </Card>
        <ErrorBanner message={action.error} />
        <Button label="Start trip" onPress={start} busy={action.busy} disabled={photo === null || !canTrackHere()} />
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  selfie: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.md, backgroundColor: colors.background },
});
