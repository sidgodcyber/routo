import {
  type TripDetail,
  type TripRatingRow,
  cancelTrip,
  deleteDraftTrip,
  endTrip,
  fetchTrip,
  fetchTripRatings,
  friendlyError,
  publishTrip,
  rateRide,
  useAction,
  useSession,
} from '@routo/mobile';
import { BRAND, formatINR, formatIndiaDateTime, indiaTime } from '@routo/shared';
import {
  AppText,
  Button,
  Card,
  ErrorBanner,
  JourneyLine,
  LoadingScreen,
  MessageScreen,
  RatingCard,
  Row,
  Screen,
  StatusBadge,
  TextField,
  ValueRow,
} from '@routo/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';
import { SEAT_CLASS, TRIP_STATUS } from '../../lib/labels.ts';
import { isTracking, sendWaitingPositions, startTracking, stopTracking } from '../../lib/tracking.ts';

/** One of the driver's trips. A draft can be published or deleted here; a published trip can be cancelled. */
export default function Trip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client, serverIsLocal } = useSession();
  const { demoActive, getTrip, publishTrip: publishDemoTrip, cancelTrip: cancelDemoTrip, deleteTrip, startTrip: startDemoTrip, endTrip: endDemoTrip } = useDemo();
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
      if (!demoActive) void load();
    }, [demoActive, load]),
  );

  const shown = demoActive ? getTrip(id) : trip;
  if (shown === null || shown === undefined) {
    return loadError === null ? <LoadingScreen /> : <MessageScreen title="Could not load this trip" body={loadError} />;
  }

  const onPublish = () => {
    if (demoActive) {
      publishDemoTrip(shown.id);
      return;
    }
    void action.run(() => publishTrip(client, shown.id)).then((ok) => {
      if (ok) void load();
    });
  };
  const onDelete = () =>
    Alert.alert('Delete this draft?', 'It has not been listed, so no passenger has seen it.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (demoActive) {
            deleteTrip(shown.id);
            router.back();
            return;
          }
          void action.run(() => deleteDraftTrip(client, shown.id)).then((ok) => ok && router.back());
        },
      },
    ]);

  const onStart = () => {
    if (!demoActive) {
      router.push({ pathname: '/start/[id]', params: { id: shown.id } });
      return;
    }
    Alert.alert('Start this trip?', 'Demo mode: the selfie and location checks are skipped, and the trip starts straight away.', [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Start trip', onPress: () => startDemoTrip(shown.id) },
    ]);
  };

  return (
    <Screen>
      <Card>
        <AppText variant="title">
          {shown.origin} to {shown.destination}
        </AppText>
        <StatusBadge {...TRIP_STATUS[shown.status]} />
        <Row label="Departure" value={formatIndiaDateTime(new Date(shown.departureAt))} />
        <Row label="Bookings close" value={formatIndiaDateTime(new Date(shown.bookingClosesAt))} />
        <Row label="Vehicle" value={shown.vehicle} />
        {shown.isReturnDeal && shown.comparePaise !== null && (
          <Row label="Return trip deal" value={`Regular fare ${formatINR(shown.comparePaise)}`} />
        )}
        {shown.status === 'draft' && (
          <AppText variant="small" tone="muted">
            Passengers cannot see a draft. Publish it to open its seats for booking.
          </AppText>
        )}
      </Card>

      <Card>
        <AppText variant="heading">Stops</AppText>
        <JourneyLine
          stops={shown.stops.map((s) => ({ time: indiaTime(new Date(s.scheduledAt)), place: s.name, detail: s.kind === 'pickup' ? 'Pickup' : 'Drop' }))}
        />
      </Card>

      <Card>
        <AppText variant="heading">Seats</AppText>
        {shown.seats.map((s) => (
          <ValueRow key={s.code} label={`${s.code} · ${SEAT_CLASS[s.seatClass]}`} value={formatINR(s.pricePaise)} />
        ))}
      </Card>

      <ErrorBanner message={action.error} />
      {shown.status === 'draft' && (
        <>
          <Button label="Publish trip" onPress={onPublish} busy={action.busy} />
          <Button label="Delete draft" variant="quiet" onPress={onDelete} disabled={action.busy} />
        </>
      )}
      {shown.status !== 'draft' && shown.status !== 'cancelled' && (
        <Button label="Passenger list" variant="secondary" onPress={() => router.push({ pathname: '/manifest/[id]', params: { id: shown.id } })} />
      )}
      {(shown.status === 'scheduled' || shown.status === 'booking_closed') && <Button label="Start trip" onPress={onStart} />}
      {shown.status === 'in_progress' && (
        <OnTheWay tripId={shown.id} onEnded={() => (demoActive ? undefined : void load())} />
      )}
      {(shown.status === 'scheduled' || shown.status === 'booking_closed') && (
        <CancelTrip
          tripId={shown.id}
          onCancelled={() => {
            if (demoActive) {
              cancelDemoTrip(shown.id);
              return;
            }
            void load();
          }}
          demoActive={demoActive}
        />
      )}
      {shown.status === 'completed' && (
        <Card>
          <AppText variant="heading">Trip completed</AppText>
          <AppText tone="secondary">The passenger list is closed and no more seats can be booked.</AppText>
        </Card>
      )}
      {shown.status === 'completed' && !demoActive && <RatePassengers tripId={shown.id} />}
    </Screen>
  );
}

/** After the trip: the driver rates each booking's passengers, once each (D101). Only staff see these ratings. */
function RatePassengers({ tripId }: { tripId: string }) {
  const { client, serverIsLocal } = useSession();
  const [rows, setRows] = useState<TripRatingRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchTripRatings(client, tripId)
      .then((next) => {
        setRows(next);
        setError(null);
      })
      .catch((e: unknown) => setError(friendlyError(e, { serverIsLocal })));
  }, [client, tripId, serverIsLocal]);
  useEffect(load, [load]);

  if (rows === null) return <ErrorBanner message={error} />;
  if (rows.length === 0) return null;
  return (
    <>
      <AppText variant="heading">Rate your passengers</AppText>
      {rows.map((row) => (
        <RatePassenger key={row.booking_id} row={row} onSent={load} />
      ))}
    </>
  );
}

function RatePassenger({ row, onSent }: { row: TripRatingRow; onSent: () => void }) {
  const { client } = useSession();
  const router = useRouter();
  const send = useAction();
  const names = row.passenger_names ?? `Booking ${row.booking_code}`;
  return (
    <>
    <RatingCard
      title={names}
      prompt={`${row.seats === 1 ? '1 seat' : `${row.seats} seats`}, booking ${row.booking_code}. Only the ${BRAND.name} team sees this.`}
      given={row.stars === null ? null : { stars: row.stars, comment: null }}
      canRate={row.can_rate}
      rateUntil={null}
      busy={send.busy}
      error={send.error}
      onSubmit={(stars, comment) => void send.run(() => rateRide(client, row.booking_id, stars, comment)).then((ok) => ok && onSent())}
    />
    <Button
      label={`Report a problem with ${row.seats === 1 ? 'this passenger' : 'these passengers'}`}
      variant="quiet"
      compact
      icon="chatbox-ellipses-outline"
      onPress={() =>
        router.push({ pathname: '/complaints/new' as never, params: { bookingId: row.booking_id, about: `${names}, booking ${row.booking_code}` } })
      }
    />
    </>
  );
}

/**
 * Cancelling a published trip: every passenger who paid gets a full refund
 * (rule 8), and they see the reason given here.
 */
function CancelTrip({ tripId, onCancelled, demoActive }: { tripId: string; onCancelled: () => void; demoActive: boolean }) {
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

  const confirm = () => {
    if (demoActive) {
      onCancelled();
      setDone('Trip cancelled in demo mode. Every passenger would be refunded in full.');
      return;
    }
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
  };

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
  const { demoActive, endTrip: endDemoTrip } = useDemo();
  const action = useAction();
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [waiting, setWaiting] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (demoActive) return;
      void isTracking(tripId).then(setSharing);
      void sendWaitingPositions().then(setWaiting);
    }, [demoActive, tripId]),
  );

  if (demoActive) {
    return (
      <Card>
        <AppText variant="label">Trip in progress (demo)</AppText>
        <AppText variant="small" tone="muted">
          Passengers can follow the car and see the passenger list. Ending the trip stops the demo journey.
        </AppText>
        <Button
          label="End trip"
          onPress={() =>
            Alert.alert('End this trip?', 'Demo mode: the trip is marked as completed.', [
              { text: 'Not yet', style: 'cancel' },
              {
                text: 'End trip',
                onPress: () => {
                  endDemoTrip(tripId);
                  onEnded();
                },
              },
            ])
          }
        />
      </Card>
    );
  }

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
