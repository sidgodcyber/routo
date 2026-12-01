import { createShareLink, fetchBooking, fetchTripLive, trackingUrl, useAction, useSession } from '@routo/mobile';
import { indiaTime } from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, LoadingScreen, MessageScreen, Screen, Stack, ValueRow } from '@routo/ui';
import Constants from 'expo-constants';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Share } from 'react-native';
import { LiveMap } from '../../components/live-map.tsx';
import { useLoad } from '../../lib/use-load.ts';

/** How often the car's position is read again. */
const LIVE_REFRESH_MS = 10_000;

/** Following the car on a booked trip: the map, the family link and SOS. `id` is the booking. */
export default function Track() {
  const router = useRouter();
  const { client } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const booking = useLoad((c) => fetchBooking(c, id), [id]);
  const tripId = booking.data?.tripId;
  const live = useLoad((c) => (tripId === undefined ? Promise.resolve(null) : fetchTripLive(c, tripId)), [tripId], { refreshMs: LIVE_REFRESH_MS });
  const share = useAction();

  if (booking.data === null) {
    return booking.error === null ? <LoadingScreen /> : <MessageScreen title="Could not load this ride" body={booking.error} />;
  }
  const b = booking.data;
  const l = live.data;
  const position = l?.position ?? null;

  async function shareWithFamily() {
    const link = await createShareLink(client, b.id);
    const extra = Constants.expoConfig?.extra as { trackingUrl?: string; supabaseUrl: string };
    const url = trackingUrl(link.token, { trackingBase: extra.trackingUrl, supabaseUrl: extra.supabaseUrl });
    await Share.share({ message: `Follow my Routo ride from ${b.pickup.hubName} to ${b.drop.hubName}: ${url}` });
  }

  const statusLine =
    l === null
      ? 'Loading…'
      : l.status === 'in_progress'
        ? position === null
          ? 'The trip has started. The car will appear when its location arrives.'
          : `On the way. Location from ${indiaTime(new Date(position.recorded_at))}.`
        : l.status === 'completed'
          ? 'This trip has ended.'
          : l.status === 'cancelled'
            ? 'This trip was cancelled.'
            : `The car appears here once the driver starts the trip, around ${indiaTime(new Date(b.pickup.at))}.`;

  return (
    <Screen>
      <Stack gap="lg">
        <AppText variant="title">
          {b.origin} to {b.destination}
        </AppText>
        <LiveMap
          car={position === null ? null : { lat: position.lat, lng: position.lng }}
          trail={l?.trail ?? []}
          pins={[
            { lat: b.pickup.lat, lng: b.pickup.lng, label: `Get on: ${b.pickup.hubName}` },
            { lat: b.drop.lat, lng: b.drop.lng, label: `Get off: ${b.drop.hubName}` },
          ]}
        />
        <AppText tone="muted">{statusLine}</AppText>
        <ErrorBanner message={live.error} />
        <Card>
          <ValueRow label={`Get on, ${indiaTime(new Date(b.pickup.at))}`} value={b.pickup.hubName} />
          <ValueRow label={`Get off, ${indiaTime(new Date(b.drop.at))}`} value={b.drop.hubName} />
        </Card>
        {l !== null && l.status !== 'completed' && l.status !== 'cancelled' && (
          <Card>
            <AppText variant="label">Share with family</AppText>
            <AppText tone="muted">They can follow the car in a browser, without the app, until two hours after the trip ends.</AppText>
            <ErrorBanner message={share.error} />
            <Button label="Send a tracking link" variant="secondary" busy={share.busy} onPress={() => void share.run(shareWithFamily)} />
          </Card>
        )}
        <Button label="SOS" onPress={() => router.push({ pathname: '/sos', params: { bookingId: b.id } })} />
      </Stack>
    </Screen>
  );
}
