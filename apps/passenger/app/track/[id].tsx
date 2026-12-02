import { createShareLink, fetchBooking, fetchTripLive, trackingUrl, useAction, useSession } from '@routo/mobile';
import { BRAND, formatRegistration, indiaTime } from '@routo/shared';
import {
  AppText,
  Avatar,
  Button,
  Card,
  ErrorBanner,
  JourneyLine,
  LoadingScreen,
  MessageScreen,
  Screen,
  Stack,
  StepProgress,
  VerifiedBadge,
  spacing,
} from '@routo/ui';
import Constants from 'expo-constants';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Share, StyleSheet, View } from 'react-native';
import { LiveMap } from '../../components/live-map.tsx';
import { useLoad } from '../../lib/use-load.ts';

/** How often the car's position is read again. */
const LIVE_REFRESH_MS = 10_000;

const STEPS = ['Pickup', 'On the road', 'Arrived'] as const;

interface Vehicle {
  vehicle_make: string;
  vehicle_model: string;
  vehicle_color: string | null;
  registration_number: string | null;
  driver_name: string;
}

/**
 * Following the car on a booked trip: the map, where the trip stands, the
 * driver and car, the family link and SOS. `id` is the booking. No arrival
 * estimate is shown: none is computed (D93); the times are the scheduled ones.
 */
export default function Track() {
  const router = useRouter();
  const { client } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const booking = useLoad((c) => fetchBooking(c, id), [id]);
  const tripId = booking.data?.tripId;
  const live = useLoad((c) => (tripId === undefined ? Promise.resolve(null) : fetchTripLive(c, tripId)), [tripId], { refreshMs: LIVE_REFRESH_MS });
  // The car and driver, as on the booking: given to passengers with a paid seat (D33).
  const vehicle = useLoad(
    async (c) => {
      if (tripId === undefined) return null;
      const { data, error } = await c.rpc('trip_listing', { p_trip_id: tripId });
      if (error) throw error;
      return ((data as Vehicle[] | null) ?? [])[0] ?? null;
    },
    [tripId],
  );
  const share = useAction();

  if (booking.data === null) {
    return booking.error === null ? <LoadingScreen /> : <MessageScreen title="Could not load this ride" body={booking.error} />;
  }
  const b = booking.data;
  const l = live.data;
  const position = l?.position ?? null;
  const running = l !== null && l.status !== 'completed' && l.status !== 'cancelled';

  async function shareWithFamily() {
    const link = await createShareLink(client, b.id);
    const extra = Constants.expoConfig?.extra as { trackingUrl?: string; supabaseUrl: string };
    const url = trackingUrl(link.token, { trackingBase: extra.trackingUrl, supabaseUrl: extra.supabaseUrl });
    await Share.share({ message: `Follow my ${BRAND.name} ride from ${b.pickup.hubName} to ${b.drop.hubName}: ${url}` });
  }

  const step = l === null ? 0 : l.status === 'in_progress' ? 1 : l.status === 'completed' ? 2 : l.status === 'cancelled' ? -1 : 0;
  const headline =
    l === null
      ? 'Loading…'
      : l.status === 'in_progress'
        ? 'On the road'
        : l.status === 'completed'
          ? 'This trip has ended'
          : l.status === 'cancelled'
            ? 'This trip was cancelled'
            : `Pickup at ${indiaTime(new Date(b.pickup.at))}`;
  const statusLine =
    l === null
      ? ''
      : l.status === 'in_progress'
        ? position === null
          ? 'The trip has started. The car appears when its location arrives.'
          : `Location from ${indiaTime(new Date(position.recorded_at))}. Drop at ${b.drop.hubName} around ${indiaTime(new Date(b.drop.at))}.`
        : l.status === 'completed' || l.status === 'cancelled'
          ? ''
          : `${b.pickup.hubName}. The car appears on the map once the driver starts the trip.`;

  return (
    <Screen>
      <LiveMap
        car={position === null ? null : { lat: position.lat, lng: position.lng }}
        trail={l?.trail ?? []}
        pins={[
          { lat: b.pickup.lat, lng: b.pickup.lng, label: `Get on: ${b.pickup.hubName}` },
          { lat: b.drop.lat, lng: b.drop.lng, label: `Get off: ${b.drop.hubName}` },
        ]}
      />

      <Card>
        <AppText variant="title">{headline}</AppText>
        {statusLine !== '' && (
          <AppText variant="small" tone="secondary">
            {statusLine}
          </AppText>
        )}
        {step >= 0 && <StepProgress steps={STEPS} current={step} />}
      </Card>
      <ErrorBanner message={live.error} />

      {vehicle.data != null && (
        <Card>
          <View style={styles.driverRow}>
            <Avatar name={vehicle.data.driver_name} />
            <View style={styles.fill}>
              <AppText variant="heading">{vehicle.data.driver_name}</AppText>
              <VerifiedBadge />
              <AppText variant="small" tone="secondary">
                {vehicle.data.vehicle_make} {vehicle.data.vehicle_model}
                {vehicle.data.registration_number === null ? '' : ` · ${formatRegistration(vehicle.data.registration_number)}`}
              </AppText>
            </View>
          </View>
          {running && (
            <View style={styles.actions}>
              <View style={styles.fill}>
                <Button label="Share" variant="secondary" compact icon="share-social-outline" busy={share.busy} onPress={() => void share.run(shareWithFamily)} />
              </View>
              <View style={styles.fill}>
                <Button label="SOS" variant="danger" compact onPress={() => router.push({ pathname: '/sos', params: { bookingId: b.id } })} />
              </View>
            </View>
          )}
          <ErrorBanner message={share.error} />
        </Card>
      )}

      <Card>
        <JourneyLine
          stops={[
            { time: indiaTime(new Date(b.pickup.at)), place: b.pickup.hubName, detail: 'Get on' },
            { time: indiaTime(new Date(b.drop.at)), place: b.drop.hubName, detail: 'Get off' },
          ]}
        />
      </Card>

      {running && (
        <Stack gap="xs">
          <AppText variant="small" tone="muted">
            Share sends family a link to follow the car in a browser, without the app, until two hours after the trip ends.
          </AppText>
        </Stack>
      )}
      {vehicle.data == null && running && (
        <Button label="SOS" variant="danger" onPress={() => router.push({ pathname: '/sos', params: { bookingId: b.id } })} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: 2 },
  driverRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
