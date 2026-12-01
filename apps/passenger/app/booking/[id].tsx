import {
  type BookingSummary,
  cancelBooking,
  fetchBooking,
  fetchCancellationQuote,
  releaseHold,
  useAction,
  useSession,
} from '@routo/mobile';
import {
  BOOKING_STAGE_LABEL,
  bookingStage,
  formatDayLabel,
  formatINR,
  formatRegistration,
  holdTimeLeft,
  indiaDate,
  indiaTime,
} from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, LoadingScreen, MessageScreen, Screen, Stack, StatusBadge, ValueRow } from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLoad, useNow } from '../../lib/use-load.ts';

interface Vehicle {
  vehicle_make: string;
  vehicle_model: string;
  vehicle_color: string | null;
  registration_number: string | null;
  driver_name: string;
}

/** A booking or hold: the countdown while seats are held, paying, the car once paid, and cancelling. */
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

  // The car is shown once the booking is paid for: its registration number is only given then (D33).
  const vehicle = useLoad(
    async (c) => {
      if (b === null || stage !== 'confirmed') return null;
      const { data, error } = await c.rpc('trip_listing', { p_trip_id: b.tripId });
      if (error) throw error;
      return ((data as Vehicle[] | null) ?? [])[0] ?? null;
    },
    [b?.tripId, stage],
  );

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
        {stage === 'confirmed' && vehicle.data != null && (
          <Card>
            <AppText variant="label">Your car</AppText>
            {vehicle.data.registration_number !== null && <AppText variant="heading">{formatRegistration(vehicle.data.registration_number)}</AppText>}
            <AppText tone="muted">
              {[`${vehicle.data.vehicle_make} ${vehicle.data.vehicle_model}`, vehicle.data.vehicle_color].filter(Boolean).join(', ')} · Driver {vehicle.data.driver_name}
            </AppText>
          </Card>
        )}
        {stage === 'cancelled' && <Cancelled b={b} />}
        {(stage === 'confirmed' || stage === 'completed') && (
          <Card>
            <Button label="Track your ride" onPress={() => router.push({ pathname: '/track/[id]', params: { id: b.id } })} />
            {stage === 'confirmed' && (
              <Button label="SOS" variant="secondary" onPress={() => router.push({ pathname: '/sos', params: { bookingId: b.id } })} />
            )}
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
            <Button label={`Pay ${formatINR(b.totalPaise)}`} onPress={() => router.push({ pathname: '/pay/[id]', params: { id: b.id } })} />
            <AppText variant="small" tone="muted">
              Starting to pay gives you a few more minutes to finish.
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
        {stage === 'confirmed' && <CancelBooking bookingId={b.id} onCancelled={() => void booking.reload()} />}

        <AppText variant="small" tone="muted">
          Booking reference {b.code}
        </AppText>
      </Stack>
    </Screen>
  );
}

/** Why the booking was cancelled and where its refund stands. */
function Cancelled({ b }: { b: BookingSummary }) {
  const refund = b.refunds[0];
  const byDriver = b.cancelledBy === 'driver';
  return (
    <Card>
      <AppText variant="label">{byDriver ? 'The driver cancelled this trip' : 'You cancelled this booking'}</AppText>
      {byDriver && b.cancelReason !== null && <AppText tone="muted">{b.cancelReason}</AppText>}
      {b.refundPaise > 0 ? (
        <AppText>
          {refund?.status === 'processed'
            ? `${formatINR(b.refundPaise)} is refunded to the way you paid. Banks usually take 5 to 7 working days.`
            : `Your refund of ${formatINR(b.refundPaise)} is on its way. Routo will send it if it does not reach you.`}
        </AppText>
      ) : (
        <AppText tone="muted">Nothing is refunded: bookings had already closed.</AppText>
      )}
      {b.cancellationFeePaise > 0 && <ValueRow label="Cancellation fee kept" value={formatINR(b.cancellationFeePaise)} />}
    </Card>
  );
}

/** Cancelling: shows what comes back, seat by seat, before the passenger confirms (rule 8). */
function CancelBooking({ bookingId, onCancelled }: { bookingId: string; onCancelled: () => void }) {
  const { client } = useSession();
  const quote = useAction();
  const cancel = useAction();
  const [seats, setSeats] = useState<Awaited<ReturnType<typeof fetchCancellationQuote>> | null>(null);

  if (seats === null) {
    return (
      <Card>
        <ErrorBanner message={quote.error} />
        <Button
          label="Cancel booking"
          variant="secondary"
          busy={quote.busy}
          onPress={() => void quote.run(async () => setSeats(await fetchCancellationQuote(client, bookingId)))}
        />
      </Card>
    );
  }

  const refund = seats.reduce((sum, s) => sum + s.refund_paise, 0);
  const fee = seats.reduce((sum, s) => sum + s.fee_paise, 0);
  const tier = seats[0]?.tier;
  return (
    <Card>
      <AppText variant="label">Cancel this booking?</AppText>
      <AppText tone="muted">
        {tier === 'free'
          ? 'Cancelling now is free.'
          : tier === 'fee'
            ? 'The trip leaves within 24 hours, so 10% of each seat (at most ₹100) is kept.'
            : 'Bookings have closed, so nothing can be refunded.'}
      </AppText>
      {fee > 0 && <ValueRow label="Cancellation fee" value={formatINR(fee)} />}
      <ValueRow label="You get back" value={formatINR(refund)} strong />
      <ErrorBanner message={cancel.error} />
      <Button
        label={refund > 0 ? `Cancel and get ${formatINR(refund)} back` : 'Cancel without a refund'}
        busy={cancel.busy}
        onPress={() =>
          void cancel.run(async () => {
            await cancelBooking(client, bookingId);
            onCancelled();
          })
        }
      />
      <Button label="Keep my booking" variant="quiet" onPress={() => setSeats(null)} />
    </Card>
  );
}
