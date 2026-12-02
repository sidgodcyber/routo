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
  BRAND,
  bookingStage,
  durationLabel,
  formatDayLabel,
  formatINR,
  formatRegistration,
  holdTimeLeft,
  indiaDate,
  indiaTime,
} from '@routo/shared';
import {
  AppText,
  BottomBar,
  Button,
  Card,
  ErrorBanner,
  Icon,
  JourneyLine,
  LoadingScreen,
  MessageScreen,
  Notice,
  PriceTag,
  Screen,
  Stack,
  StatusBadge,
  ValueRow,
  VehicleThumb,
  VerifiedBadge,
  colors,
  radius,
  spacing,
  type,
} from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLoad, useNow } from '../../lib/use-load.ts';

interface Vehicle {
  vehicle_make: string;
  vehicle_model: string;
  vehicle_color: string | null;
  registration_number: string | null;
  driver_name: string;
}

/** A booking or hold: the countdown while seats are held, paying, the confirmation once paid, and cancelling. */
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
  const booked = stage === 'confirmed';

  return (
    <Screen
      footer={
        stage === 'held' ? (
          <BottomBar>
            <ErrorBanner message={release.error} />
            <Button label={`Pay ${formatINR(b.totalPaise)}`} onPress={() => router.push({ pathname: '/pay/[id]', params: { id: b.id } })} icon="arrow-forward" />
            <Button
              label="Let these seats go"
              variant="quiet"
              compact
              busy={release.busy}
              onPress={() =>
                void release.run(async () => {
                  await releaseHold(client, b.id);
                  await booking.reload();
                })
              }
            />
          </BottomBar>
        ) : undefined
      }
    >
      {booked ? (
        <View style={styles.confirmed}>
          <View style={styles.checkCircle}>
            <Icon name="checkmark" size="lg" color={colors.accentInk} />
          </View>
          <AppText variant="display" center>
            You&apos;re booked
          </AppText>
          <AppText tone="secondary" center>
            {b.origin} to {b.destination}, {formatDayLabel(indiaDate(pickup))}
          </AppText>
          <View style={styles.reference}>
            <AppText variant="caption" tone="muted">
              Booking reference
            </AppText>
            <Text style={[type.heading, styles.code]}>{b.code}</Text>
          </View>
        </View>
      ) : (
        <View style={styles.titleRow}>
          <View style={styles.fill}>
            <AppText variant="title">
              {b.origin} to {b.destination}
            </AppText>
            <AppText tone="secondary">{formatDayLabel(indiaDate(pickup))}</AppText>
          </View>
          <StatusBadge label={badge.label} tone={badge.tone} />
        </View>
      )}

      {stage === 'held' && left !== null && (
        <Card soft>
          <AppText variant="label">Your seats are held for</AppText>
          <Text style={[type.display, styles.timer]} accessibilityLiveRegion="polite">
            {left.label}
          </Text>
          <AppText variant="small" tone="secondary">
            Nobody else can take them until then. If you do not pay in time, they are freed for others. Starting to pay gives you a few more minutes.
          </AppText>
        </Card>
      )}
      {stage === 'hold-expired' && (
        <Card>
          <AppText variant="heading">The hold has ended</AppText>
          <AppText tone="secondary">These seats are free for others again. You can choose seats again.</AppText>
          <Button label="Choose seats again" onPress={() => router.replace({ pathname: '/trip/[id]', params: { id: b.tripId, passengers: String(b.seats.length) } })} />
        </Card>
      )}
      {stage === 'released' && <Notice>You let these seats go. They are free for others again.</Notice>}
      {stage === 'cancelled' && <Cancelled b={b} />}

      {booked && vehicle.data != null && (
        <Card>
          <View style={styles.vehicleRow}>
            <VehicleThumb kind="car" />
            <View style={styles.fill}>
              <AppText variant="heading">
                {vehicle.data.vehicle_make} {vehicle.data.vehicle_model}
              </AppText>
              {vehicle.data.vehicle_color !== null && (
                <AppText variant="caption" tone="muted">
                  {vehicle.data.vehicle_color}
                </AppText>
              )}
              <AppText variant="small" tone="secondary">
                {vehicle.data.driver_name}
              </AppText>
              <VerifiedBadge />
            </View>
          </View>
          {vehicle.data.registration_number !== null && (
            <View style={styles.plate} accessibilityLabel={`Number plate ${formatRegistration(vehicle.data.registration_number)}`}>
              <Text style={[type.heading, styles.plateText]}>{formatRegistration(vehicle.data.registration_number)}</Text>
            </View>
          )}
        </Card>
      )}

      {(booked || stage === 'completed') && (
        <Stack gap="sm">
          <Button label="Track your ride" onPress={() => router.push({ pathname: '/track/[id]', params: { id: b.id } })} icon="navigate-outline" />
          {booked && <Button label="SOS" variant="secondary" onPress={() => router.push({ pathname: '/sos', params: { bookingId: b.id } })} />}
        </Stack>
      )}

      <Card>
        <JourneyLine
          stops={[
            { time: indiaTime(pickup), place: b.pickup.hubName, detail: 'Get on' },
            { time: indiaTime(drop), place: b.drop.hubName, detail: 'Get off' },
          ]}
          legs={[{ label: durationLabel(pickup, drop), icon: 'car-outline' }]}
        />
      </Card>

      <Card>
        {b.seats.map((s) => (
          <ValueRow
            key={s.seatCode}
            label={`Seat ${s.seatCode}: ${s.passengerName}${s.womenOnlyNeighbours ? ' (women-only neighbours)' : ''}`}
            value={formatINR(s.pricePaise)}
          />
        ))}
        <View style={styles.rule} />
        <View style={styles.totalRow}>
          <View style={styles.fill}>
            <AppText variant="label">Total</AppText>
            <AppText variant="caption" tone="muted">
              Includes GST of {formatINR(b.gstPaise)}
            </AppText>
          </View>
          <PriceTag amount={formatINR(b.totalPaise)} large />
        </View>
      </Card>

      {booked && <CancelBooking bookingId={b.id} onCancelled={() => void booking.reload()} />}

      {!booked && (
        <AppText variant="small" tone="muted">
          Booking reference {b.code}
        </AppText>
      )}
    </Screen>
  );
}

/** Why the booking was cancelled and where its refund stands. */
function Cancelled({ b }: { b: BookingSummary }) {
  const refund = b.refunds[0];
  const byDriver = b.cancelledBy === 'driver';
  return (
    <Card>
      <AppText variant="heading">{byDriver ? 'The driver cancelled this trip' : 'You cancelled this booking'}</AppText>
      {byDriver && b.cancelReason !== null && <AppText tone="secondary">{b.cancelReason}</AppText>}
      {b.refundPaise > 0 ? (
        <AppText>
          {refund?.status === 'processed'
            ? `${formatINR(b.refundPaise)} is refunded to the way you paid. Banks usually take 5 to 7 working days.`
            : `Your refund of ${formatINR(b.refundPaise)} is on its way. ${BRAND.name} will send it if it does not reach you.`}
        </AppText>
      ) : (
        <AppText tone="secondary">Nothing is refunded: bookings had already closed.</AppText>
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
      <Stack gap="sm">
        <ErrorBanner message={quote.error} />
        <Button
          label="Cancel booking"
          variant="quiet"
          busy={quote.busy}
          onPress={() => void quote.run(async () => setSeats(await fetchCancellationQuote(client, bookingId)))}
        />
      </Stack>
    );
  }

  const refund = seats.reduce((sum, s) => sum + s.refund_paise, 0);
  const fee = seats.reduce((sum, s) => sum + s.fee_paise, 0);
  const tier = seats[0]?.tier;
  return (
    <Card>
      <AppText variant="heading">Cancel this booking?</AppText>
      <AppText tone="secondary">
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
        variant="danger"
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

const styles = StyleSheet.create({
  fill: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  confirmed: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.md },
  checkCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.soft,
    borderWidth: 2,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  reference: { alignItems: 'center', marginTop: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.xl, borderRadius: radius.md, backgroundColor: colors.soft },
  code: { color: colors.primary, letterSpacing: 2 },
  timer: { color: colors.primary, fontVariant: ['tabular-nums'] },
  vehicleRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  plate: { alignSelf: 'flex-start', borderWidth: 2, borderColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  plateText: { color: colors.primary, letterSpacing: 1.5 },
  rule: { height: 1, backgroundColor: colors.border },
  totalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
