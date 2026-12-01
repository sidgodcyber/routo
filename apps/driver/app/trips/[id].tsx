import { type TripDetail, deleteDraftTrip, fetchTrip, friendlyError, publishTrip, useAction, useSession } from '@routo/mobile';
import { formatINR, formatIndiaDateTime, indiaTime } from '@routo/shared';
import {
  AppText,
  Button,
  Card,
  ErrorBanner,
  LoadingScreen,
  MessageScreen,
  Row,
  Screen,
  StatusBadge,
  ValueRow,
} from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { SEAT_CLASS, TRIP_STATUS } from '../../lib/labels.ts';

/** One of the driver's trips. A draft can be published or deleted here. */
export default function Trip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client, serverIsLocal } = useSession();
  const router = useRouter();
  const action = useAction();
  const [trip, setTrip] = useState<TripDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setTrip(await fetchTrip(client, id));
      setLoadError(null);
    } catch (e) {
      setLoadError(friendlyError(e, { serverIsLocal }));
    }
  }, [client, id, serverIsLocal]);

  useEffect(() => void load(), [load]);

  if (trip === null) {
    return loadError === null ? <LoadingScreen /> : <MessageScreen title="Could not load this trip" body={loadError} />;
  }

  const onPublish = () => {
    void action.run(() => publishTrip(client, trip.id)).then((ok) => {
      if (ok) void load();
    });
  };
  const onDelete = () =>
    Alert.alert('Delete this draft?', 'It has not been listed, so no passenger has seen it.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void action.run(() => deleteDraftTrip(client, trip.id)).then((ok) => ok && router.back()),
      },
    ]);

  return (
    <Screen>
      <Card>
        <AppText variant="heading">
          {trip.origin} → {trip.destination}
        </AppText>
        <StatusBadge {...TRIP_STATUS[trip.status]} />
        <Row label="Departure" value={formatIndiaDateTime(new Date(trip.departureAt))} />
        <Row label="Bookings close" value={formatIndiaDateTime(new Date(trip.bookingClosesAt))} />
        <Row label="Vehicle" value={trip.vehicle} />
        {trip.isReturnDeal && trip.comparePaise !== null && (
          <Row label="Return trip deal" value={`Regular fare ${formatINR(trip.comparePaise)}`} />
        )}
        {trip.status === 'draft' && (
          <AppText variant="small" tone="muted">
            Passengers cannot see a draft. Publish it to open its seats for booking.
          </AppText>
        )}
      </Card>

      <Card>
        <AppText variant="label">Stops</AppText>
        {trip.stops.map((s) => (
          <ValueRow key={s.hubId} label={`${s.kind === 'pickup' ? 'Pickup' : 'Drop'} · ${s.name}`} value={indiaTime(new Date(s.scheduledAt))} />
        ))}
      </Card>

      <Card>
        <AppText variant="label">Seats</AppText>
        {trip.seats.map((s) => (
          <ValueRow key={s.code} label={`${s.code} · ${SEAT_CLASS[s.seatClass]}`} value={formatINR(s.pricePaise)} />
        ))}
      </Card>

      <ErrorBanner message={action.error} />
      {trip.status === 'draft' && (
        <>
          <Button label="Publish trip" onPress={onPublish} busy={action.busy} />
          <Button label="Delete draft" variant="quiet" onPress={onDelete} disabled={action.busy} />
        </>
      )}
    </Screen>
  );
}
