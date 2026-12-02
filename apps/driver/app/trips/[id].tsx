import { type TripDetail, cancelTrip, deleteDraftTrip, endTrip, fetchTrip, friendlyError, publishTrip, useAction, useSession } from '@routo/mobile';
import { formatINR, formatIndiaDateTime, indiaTime } from '@routo/shared';
import {
  AppText,
  Button,
  Card,
  ErrorBanner,
  JourneyLine,
  LoadingScreen,
  MessageScreen,
  Row,
  Screen,
  StatusBadge,
  TextField,
  ValueRow,
} from '@routo/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { SEAT_CLASS, TRIP_STATUS } from '../../lib/labels.ts';
import { isTracking, sendWaitingPositions, startTracking, stopTracking } from '../../lib/tracking.ts';

/** One of the driver's trips. A draft can be published or deleted here; a published trip can be cancelled. */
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

  // Read again on every visit: starting a trip happens on another screen.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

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
        <AppText variant="title">
          {trip.origin} to {trip.destination}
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
        <AppText variant="heading">Stops</AppText>
        <JourneyLine
          stops={trip.stops.map((s) => ({ time: indiaTime(new Date(s.scheduledAt)), place: s.name, detail: s.kind === 'pickup' ? 'Pickup' : 'Drop' }))}
        />
      </Card>

      <Card>
        <AppText variant="heading">Seats</AppText>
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
      {trip.status !== 'draft' && trip.status !== 'cancelled' && (
        <Button label="Passenger list" variant="secondary" onPress={() => router.push({ pathname: '/manifest/[id]', params: { id: trip.id } })} />
      )}
      {(trip.status === 'scheduled' || trip.status === 'booking_closed') && (
        <Button label="Start trip" onPress={() => router.push({ pathname: '/start/[id]', params: { id: trip.id } })} />
      )}
      {trip.status === 'in_progress' && <OnTheWay tripId={trip.id} onEnded={() => void load()} />}
      {(trip.status === 'scheduled' || trip.status === 'booking_closed') && <CancelTrip tripId={trip.id} onCancelled={() => void load()} />}
    </Screen>
  );
}

/**
 * Cancelling a published trip: every passenger who paid gets a full refund
 * (rule 8), and they see the reason given here.
 */
function CancelTrip({ tripId, onCancelled }: { tripId: string; onCancelled: () => void }) {
  const { client } = useSession();
  const action = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<string | null>(null);

  if (done !== null) {
    return (
      <Card>
        <AppText>{done}</AppText>
      </Card>
    );
  }
  if (!open) return <Button label="Cancel trip" variant="quiet" onPress={() => setOpen(true)} />;

  const confirm = () =>
    Alert.alert('Cancel this trip?', 'Every passenger who paid gets all their money back. This cannot be undone.', [
      { text: 'Keep the trip', style: 'cancel' },
      {
        text: 'Cancel trip',
        style: 'destructive',
        onPress: () =>
          void action.run(async () => {
            const result = await cancelTrip(client, tripId, reason);
            setDone(
              result.bookingsCancelled === 0
                ? 'Trip cancelled. Nobody had booked yet.'
                : `Trip cancelled. ${result.bookingsCancelled} ${result.bookingsCancelled === 1 ? 'booking is' : 'bookings are'} being refunded in full.`,
            );
            onCancelled();
          }),
      },
    ]);

  return (
    <Card>
      <AppText variant="label">Cancel this trip</AppText>
      <AppText variant="small" tone="muted">
        Passengers who paid get a full refund and see your reason.
      </AppText>
      <TextField label="Reason" value={reason} onChangeText={setReason} maxLength={200} hint="For example: the vehicle broke down." />
      <ErrorBanner message={action.error} />
      <Button label="Cancel trip" onPress={confirm} busy={action.busy} disabled={reason.trim().length < 5} />
      <Button label="Keep the trip" variant="quiet" onPress={() => setOpen(false)} />
    </Card>
  );
}

/** While the trip runs: whether location is being shared, and ending the trip. */
function OnTheWay({ tripId, onEnded }: { tripId: string; onEnded: () => void }) {
  const { client } = useSession();
  const action = useAction();
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [waiting, setWaiting] = useState(0);

  useFocusEffect(
    useCallback(() => {
      void isTracking(tripId).then(setSharing);
      void sendWaitingPositions().then(setWaiting);
    }, [tripId]),
  );

  const end = () =>
    Alert.alert('End this trip?', 'Passengers stop seeing the car, and the trip is marked as completed.', [
      { text: 'Not yet', style: 'cancel' },
      {
        text: 'End trip',
        onPress: () =>
          void action.run(async () => {
            await endTrip(client, tripId);
            await stopTracking();
            // Positions from a stretch without signal still go up after the end (D79).
            await sendWaitingPositions();
            onEnded();
          }),
      },
    ]);

  return (
    <Card>
      <AppText variant="label">{sharing === false ? 'Your location is not being shared' : 'Sharing your location with passengers'}</AppText>
      {waiting > 0 && (
        <AppText variant="small" tone="muted">
          {waiting === 1 ? '1 position' : `${waiting} positions`} recorded without signal will be sent when the signal returns.
        </AppText>
      )}
      {sharing === false && (
        <Button label="Share location again" variant="secondary" onPress={() => void action.run(async () => {
          await startTracking(tripId);
          setSharing(await isTracking(tripId));
        })} />
      )}
      <ErrorBanner message={action.error} />
      <Button label="End trip" onPress={end} busy={action.busy} />
    </Card>
  );
}
