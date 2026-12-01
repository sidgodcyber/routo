import { fetchMyBookings, useSession } from '@routo/mobile';
import { BOOKING_STAGE_LABEL, bookingStage, formatDayLabel, indiaDate, indiaTime } from '@routo/shared';
import { AppText, Card, ErrorBanner, ListRow, LoadingScreen, Screen, Stack, StatusBadge } from '@routo/ui';
import { useRouter } from 'expo-router';
import { useLoad, useNow } from '../../lib/use-load.ts';

/** The passenger's held seats and bookings, newest first. */
export default function MyRides() {
  const router = useRouter();
  const { userId } = useSession();
  const bookings = useLoad((client) => (userId === null ? Promise.resolve([]) : fetchMyBookings(client, userId)), [userId]);
  const now = useNow();

  if (bookings.data === null && bookings.error === null) return <LoadingScreen />;

  return (
    <Screen>
      <Stack gap="lg">
        <AppText variant="title">My rides</AppText>
        <ErrorBanner message={bookings.error} />
        {bookings.data !== null && bookings.data.length === 0 ? (
          <Card>
            <AppText>No rides yet. Seats you hold and rides you book appear here.</AppText>
          </Card>
        ) : (
          <Card>
            {(bookings.data ?? []).map((b) => {
              const stage = bookingStage({ status: b.status, hold_expires_at: b.holdExpiresAt, cancel_reason: b.cancelReason }, now);
              const badge = BOOKING_STAGE_LABEL[stage];
              const pickup = new Date(b.pickup.at);
              const seats = b.seats.map((s) => s.seatCode).join(', ');
              return (
                <ListRow
                  key={b.id}
                  title={`${b.origin} to ${b.destination}`}
                  detail={`${formatDayLabel(indiaDate(pickup))}, ${indiaTime(pickup)} · ${b.seats.length === 1 ? 'Seat' : 'Seats'} ${seats}`}
                  right={<StatusBadge label={badge.label} tone={badge.tone} />}
                  onPress={() => router.push({ pathname: '/booking/[id]', params: { id: b.id } })}
                />
              );
            })}
          </Card>
        )}
      </Stack>
    </Screen>
  );
}
