import { fetchMyBookings, useSession } from '@routo/mobile';
import { BOOKING_STAGE_LABEL, bookingStage, formatDayLabel, formatINR, indiaDate, indiaTime } from '@routo/shared';
import { AppText, Card, Chip, ErrorBanner, Icon, LoadingScreen, Screen, StatusBadge, colors, spacing } from '@routo/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';
import { useLoad, useNow } from '../../lib/use-load.ts';

type Tab = 'upcoming' | 'past';

/** The passenger's held seats and bookings: what is coming, and what has been. */
export default function Bookings() {
  const router = useRouter();
  const { userId } = useSession();
  const { demoActive, bookings: demoBookings } = useDemo();
  const bookings = useLoad((client) => (userId === null ? Promise.resolve([]) : fetchMyBookings(client, userId)), [userId], {
    enabled: !demoActive,
  });
  const now = useNow();
  const [tab, setTab] = useState<Tab>('upcoming');
  const data = demoActive ? demoBookings : bookings.data;

  if (data === null && bookings.error === null) return <LoadingScreen />;

  const rows = (data ?? []).map((b) => {
    const stage = bookingStage({ status: b.status, hold_expires_at: b.holdExpiresAt, cancel_reason: b.cancelReason }, now);
    const upcoming = (stage === 'held' || stage === 'confirmed') && new Date(b.drop.at) > now;
    return { b, stage, upcoming };
  });
  const shown = rows.filter((r) => r.upcoming === (tab === 'upcoming'));

  return (
    <Screen>
      <AppText variant="title">Bookings</AppText>
      <View style={styles.tabs} accessibilityRole="tablist">
        <Chip label={`Upcoming · ${rows.filter((r) => r.upcoming).length}`} selected={tab === 'upcoming'} onPress={() => setTab('upcoming')} />
        <Chip label="Past" selected={tab === 'past'} onPress={() => setTab('past')} />
      </View>
      <ErrorBanner message={bookings.error} />
      {shown.length === 0 ? (
        <Card soft>
          <AppText variant="heading">{tab === 'upcoming' ? 'Nothing coming up' : 'No past rides yet'}</AppText>
          <AppText tone="secondary">
            {tab === 'upcoming' ? 'Seats you hold and rides you book appear here.' : 'Rides you have taken or cancelled appear here.'}
          </AppText>
        </Card>
      ) : (
        shown.map(({ b, stage }) => {
          const badge = BOOKING_STAGE_LABEL[stage];
          const pickup = new Date(b.pickup.at);
          const seats = b.seats.map((s) => s.seatCode).join(', ');
          return (
            <Pressable
              key={b.id}
              onPress={() => router.push({ pathname: '/booking/[id]', params: { id: b.id } })}
              accessibilityRole="button"
              accessibilityLabel={`${b.origin} to ${b.destination}, ${formatDayLabel(indiaDate(pickup))} at ${indiaTime(pickup)}, ${badge.label}`}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Card>
                <View style={styles.top}>
                  <View style={styles.fill}>
                    <AppText variant="heading">
                      {b.origin} to {b.destination}
                    </AppText>
                    <View style={styles.meta}>
                      <Icon name="calendar-outline" size="sm" />
                      <AppText variant="small" tone="secondary">
                        {formatDayLabel(indiaDate(pickup))}, {indiaTime(pickup)}
                      </AppText>
                    </View>
                  </View>
                  <StatusBadge label={badge.label} tone={badge.tone} />
                </View>
                <View style={styles.foot}>
                  <AppText variant="small" tone="secondary">
                    {b.pickup.hubName} · {b.seats.length === 1 ? 'Seat' : 'Seats'} {seats}
                  </AppText>
                  <AppText variant="label">{formatINR(b.totalPaise)}</AppText>
                </View>
              </Card>
            </Pressable>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: 4 },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.md },
  pressed: { opacity: 0.7 },
});
