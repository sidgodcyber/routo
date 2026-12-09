import Ionicons from '@expo/vector-icons/Ionicons';
import { type ChainClaim, fetchAvailableClaims } from '@routo/mobile';
import { formatINR } from '@routo/shared';
import { AppText, Button, Card, Chip, ErrorBanner, LoadingScreen, PriceTag, Screen, Stack, StatusBadge, colors, radius, spacing } from '@routo/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';
import { useLoad } from '../../lib/use-load.ts';

type FilterStatus = 'all' | 'active' | 'pending';

/** Browse available multi-driver Chain Rides & open route claims. */
export default function ChainIndex() {
  const router = useRouter();
  const { demoActive, chains: demoChains } = useDemo();
  const [filter, setFilter] = useState<FilterStatus>('all');

  const live = useLoad((client) => fetchAvailableClaims(client), [], { enabled: !demoActive });
  const claims: ChainClaim[] = demoActive ? demoChains : (live.data ?? []);

  if (!demoActive && live.data === null && live.error === null) {
    return <LoadingScreen />;
  }

  const shown = claims.filter((c) => (filter === 'all' ? true : c.status === filter));

  return (
    <Screen>
      <Stack gap="lg">
        <View style={styles.heroBanner}>
          <View style={{ flex: 1, gap: 4 }}>
            <AppText variant="title">Chain Rides</AppText>
            <AppText variant="small" tone="secondary">
              Connect across verified drivers with planned hub transfers — one booking, one ticket.
            </AppText>
          </View>
          <Button label="+ Request Route" compact onPress={() => router.push('/chain/create')} />
        </View>

        <View style={styles.filterRow}>
          <Chip label={`All · ${claims.length}`} selected={filter === 'all'} onPress={() => setFilter('all')} />
          <Chip label="Ready to book" selected={filter === 'active'} onPress={() => setFilter('active')} />
          <Chip label="Needs driver" selected={filter === 'pending'} onPress={() => setFilter('pending')} />
        </View>

        {!demoActive && <ErrorBanner message={live.error} />}

        {shown.length === 0 ? (
          <Card soft>
            <AppText variant="heading">No chain routes found</AppText>
            <AppText tone="secondary">Request a custom route with waypoints and drivers can accept segments.</AppText>
            <Button label="Create Chain Route" onPress={() => router.push('/chain/create')} icon="git-network-outline" />
          </Card>
        ) : (
          shown.map((claim) => {
            const hops =
              claim.waypoint_names?.join(' → ') ??
              `${claim.origin_name ?? 'Origin'} → ${claim.destination_name ?? 'Destination'}`;
            const active = claim.status === 'active';
            return (
              <Pressable
                key={claim.id}
                onPress={() => router.push({ pathname: '/chain/[id]', params: { id: claim.id } })}
                style={({ pressed }) => pressed && { opacity: 0.72 }}
                accessibilityRole="button"
              >
                <Card>
                  <View style={styles.cardTop}>
                    <View style={styles.legBadge}>
                      <Ionicons name="git-network-outline" size={13} color={colors.onPrimary} />
                      <Text style={styles.legBadgeText}>{claim.segments_count} legs</Text>
                    </View>
                    <StatusBadge
                      label={active ? `${claim.available_seats} seats left` : 'Waiting driver'}
                      tone={active ? 'good' : 'waiting'}
                    />
                    <PriceTag amount={formatINR(claim.price_paise)} />
                  </View>

                  <AppText variant="heading">{hops}</AppText>
                  <AppText variant="small" tone="secondary">
                    {claim.transfer_wait ?? 'Hub transfer included'} · {claim.total_duration ?? 'Multi-driver'}
                  </AppText>

                  <View style={styles.segmentStrip}>
                    {claim.segments.map((seg, idx) => (
                      <View key={seg.id} style={styles.segChip}>
                        <Ionicons name="car-outline" size={12} color={colors.accentInk} />
                        <Text style={styles.segChipText}>
                          Leg {idx + 1}: {seg.driver_name ?? 'Verified driver'} ({formatINR(seg.price_paise)})
                        </Text>
                      </View>
                    ))}
                  </View>

                  <Button
                    label={active ? 'Select Stop & Book' : 'View Route Status'}
                    variant="secondary"
                    compact
                    onPress={() => router.push({ pathname: '/chain/[id]', params: { id: claim.id } })}
                  />
                </Card>
              </Pressable>
            );
          })
        )}
      </Stack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroBanner: { gap: spacing.sm },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  legBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  legBadgeText: { fontSize: 11, fontWeight: '700', color: colors.onPrimary },
  segmentStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  segChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.soft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  segChipText: { fontSize: 11.5, fontWeight: '600', color: colors.accentInk },
});

