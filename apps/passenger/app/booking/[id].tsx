import { fetchBooking, releaseHold, useAction, useSession } from '@routo/mobile';
import { BOOKING_STAGE_LABEL, bookingStage, formatDayLabel, formatINR, holdTimeLeft, indiaDate, indiaTime } from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, LoadingScreen, MessageScreen, Screen, Stack, StatusBadge, ValueRow } from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useLoad, useNow } from '../../lib/use-load.ts';

/** A booking or hold: the countdown while seats are held, the trip, the passengers and the price. */
export default function Booking() {
  const router = useRouter();
  const { client } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const booking = useLoad((c) => fetchBooking(c, id), [id]);
  const now = useNow();
  const release = useAction();

  const b = booking.data;
  const stage = b === null ? null : bookingStage({ status: b.status, hold_expires_at: b.holdExpiresAt, cancel_reason: b.cancelReason }, now);
  const left = b?.holdExpiresAt == null ? null : holdTimeLeft(new Date(b.holdExpiresAt), now);

  // When the countdown reaches zero, read the booking again so the screen shows what the server says.
  const expired = left?.expired ?? false;
  useEffect(() => {
    if (expired) void booking.reload();
  }, [expired, booking.reload]);

  if (b === null) {
    return booking.error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Could not load this booking" body={booking.error} actionLabel="Try again" onAction={() => void booking.reload()} />
    );
  }

  const badge = BOOKING_STAGE_LABEL[stage!];
  const pickup = new Date(b.pickup.at);
  const drop = new Date(b.drop.at);

  return (
    <Screen>
      <Stack gap="lg">
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <AppText variant="title">
            {b.origin} to {b.destination}
          </AppText>
          <StatusBadge label={badge.label} tone={badge.tone} />
        </View>

        {stage === 'held' && left !== null && (
          <Card>
            <AppText variant="label">Your seats are held for</AppText>
            <AppText variant="title">{left.label}</AppText>
            <AppText tone="muted">Nobody else can take them until then. If you do not pay in time, they are freed for others.</AppText>
          </Card>
        )}
        {stage === 'hold-expired' && (
          <Card>
            <AppText variant="label">The hold has ended</AppText>
            <AppText tone="muted">These seats are free for others again. You can search and choose seats again.</AppText>
            <Button label="Choose seats again" onPress={() => router.replace({ pathname: '/trip/[id]', params: { id: b.tripId, passengers: String(b.seats.length) } })} />
          </Card>
        )}
        {stage === 'released' && (
          <Card>
            <AppText tone="muted">You let these seats go. They are free for others again.</AppText>
          </Card>
        )}

        <Card>
          <AppText variant="label">{formatDayLabel(indiaDate(pickup))}</AppText>
          <ValueRow label={`Get on, ${indiaTime(pickup)}`} value={b.pickup.hubName} />
          <ValueRow label={`Get off, ${indiaTime(drop)}`} value={b.drop.hubName} />
        </Card>

        <Card>
          {b.seats.map((s) => (
            <ValueRow
              key={s.seatCode}
              label={`Seat ${s.seatCode}: ${s.passengerName}${s.womenOnlyNeighbours ? ' (women-only neighbours)' : ''}`}
              value={formatINR(s.pricePaise)}
            />
          ))}
          <ValueRow label="Total" value={formatINR(b.totalPaise)} strong />
          <AppText variant="small" tone="muted">
            Includes GST of {formatINR(b.gstPaise)}.
          </AppText>
        </Card>

        {stage === 'held' && (
          <Card>
            <Button label={`Pay ${formatINR(b.totalPaise)}`} onPress={() => {}} disabled />
            <AppText variant="small" tone="muted">
              Online payment is coming soon.
            </AppText>
            <ErrorBanner message={release.error} />
            <Button
              label="Let these seats go"
              variant="quiet"
              busy={release.busy}
              onPress={() =>
                void release.run(async () => {
                  await releaseHold(client, b.id);
                  await booking.reload();
                })
              }
            />
          </Card>
        )}
        <AppText variant="small" tone="muted">
          Booking reference {b.code}
        </AppText>
      </Stack>
    </Screen>
  );
}
