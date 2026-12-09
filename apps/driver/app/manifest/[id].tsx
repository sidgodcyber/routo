import { type Manifest, type TripDetail, fetchManifest, fetchTrip, manifestHtml, useAction, useSession } from '@routo/mobile';
import { formatIndiaDateTime, indiaTime } from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, ListRow, LoadingScreen, MessageScreen, Screen, Stack, StatusBadge } from '@routo/ui';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useDemo } from '../../lib/demo.tsx';

/**
 * The passenger list (rule 4, D77): frozen when bookings close; until then a
 * preview of the seats paid for so far. It can be saved or shared as a PDF.
 */
export default function ManifestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client } = useSession();
  const { demoActive, getManifest, getTrip } = useDemo();
  const pdf = useAction();
  const [loaded, setLoaded] = useState<{ manifest: Manifest; trip: TripDetail } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useAction();

  useFocusEffect(
    useCallback(() => {
      if (demoActive) return;
      void load
        .run(async () => {
          const [manifest, trip] = await Promise.all([fetchManifest(client, id), fetchTrip(client, id)]);
          setLoaded({ manifest, trip });
        })
        .then((ok) => !ok && setError('Could not load the passenger list.'));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [client, demoActive, id]),
  );

  const demo = { manifest: getManifest(id), trip: getTrip(id) };
  const data = demoActive ? (demo.manifest !== undefined && demo.trip !== undefined ? { manifest: demo.manifest, trip: demo.trip } : null) : loaded;

  if (data === null) {
    return demoActive ? (
      <MessageScreen title="Passenger list" body="This demo trip has no passenger list." />
    ) : error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Passenger list" body={load.error ?? error} />
    );
  }
  const { manifest, trip } = data;

  const share = () =>
    void pdf.run(async () => {
      const html = manifestHtml(manifest, { route: `${trip.origin} to ${trip.destination}`, departureAt: trip.departureAt, vehicle: trip.vehicle });
      const { uri } = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Passenger list', UTI: 'com.adobe.pdf' });
    });

  return (
    <Screen>
      <Stack gap="lg">
        <Stack gap="xs">
          <AppText variant="title">
            {trip.origin} to {trip.destination}
          </AppText>
          <AppText tone="muted">{formatIndiaDateTime(new Date(trip.departureAt))}</AppText>
          <StatusBadge
            label={manifest.final ? 'Final list' : `Not final until bookings close at ${indiaTime(new Date(manifest.booking_closes_at))}`}
            tone={manifest.final ? 'good' : 'waiting'}
          />
        </Stack>
        <Card>
          {manifest.passengers.length === 0 ? (
            <AppText tone="muted">Nobody has booked yet.</AppText>
          ) : (
            manifest.passengers.map((p) => (
              <ListRow
                key={`${p.seat_code}-${p.booking_code}`}
                title={`${p.seat_code} · ${p.passenger_name}${p.women_only_adjacent ? ' (women-only neighbours)' : ''}`}
                detail={`On at ${p.pickup_hub}, ${indiaTime(new Date(p.pickup_at))} · off at ${p.drop_hub} · ${p.booking_code}`}
              />
            ))
          )}
        </Card>
        <ErrorBanner message={pdf.error} />
        <Button label="Save or share as PDF" variant="secondary" onPress={share} busy={pdf.busy} disabled={manifest.passengers.length === 0} />
      </Stack>
    </Screen>
  );
}
