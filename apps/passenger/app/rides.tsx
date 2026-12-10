import Ionicons from '@expo/vector-icons/Ionicons';
import { type ChainClaim, fetchAvailableClaims, searchTrips } from '@routo/mobile';
import {
  BRAND,
  ratingSummary,
  NO_RIDE_FILTERS,
  type RideFilters,
  type RideResult,
  type RideSort,
  TIME_OF_DAY,
  type TimeOfDay,
  addDays,
  applyRideFilters,
  durationLabel,
  formatDayLabel,
  formatINR,
  indiaTime,
  indiaToday,
  rideDeal,
  seatsLeftLabel,
} from '@routo/shared';
import {
  AppText,
  Avatar,
  Button,
  Card,
  Chip,
  ChoiceChips,
  ErrorBanner,
  MultiChoiceChips,
  Notice,
  Screen,
  Stack,
  StatusBadge,
  colors,
  radius,
  spacing,
} from '@routo/ui';
import { Stack as RouterStack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDemo } from '../lib/demo.tsx';
import { DEMO_RIDE_META, demoRidesForDate } from '../lib/demo-data.ts';
import { useLoad } from '../lib/use-load.ts';

const CAR_SIDE = require('../assets/car-side.jpg');

const EXTRAS = [
  { value: 'ac', label: 'AC only' },
  { value: 'deals', label: 'Return deals' },
] as const;
const SORTS: { value: RideSort; label: string }[] = [
  { value: 'earliest', label: 'Earliest' },
  { value: 'cheapest', label: 'Cheapest' },
];

type RideModeTab = 'all' | 'direct' | 'chain' | 'tempo';
const MODE_TABS: { value: RideModeTab; label: string }[] = [
  { value: 'all', label: 'All rides' },
  { value: 'direct', label: 'Direct cars' },
  { value: 'chain', label: 'Chain rides' },
  { value: 'tempo', label: 'Tempo' },
];

function shortPlace(name: string): string {
  return name.replace(' Railway Station', '').replace(', Uttarakhand', '').replace(', NCR', '').trim();
}

/** Available Rides: crisp header, fixed-height filter bar, and clean car & chain ride cards. */
export default function Rides() {
  const router = useRouter();
  const { demoActive, chains: demoChains } = useDemo();
  const params = useLocalSearchParams<{ from: string; to: string; fromLabel: string; toLabel: string; date: string; passengers: string }>();
  const passengers = Number(params.passengers || '1');
  const [date, setDate] = useState(params.date || indiaToday());
  const [filters, setFilters] = useState<RideFilters>(NO_RIDE_FILTERS);
  const [modeTab, setModeTab] = useState<RideModeTab>('all');
  const [showFilters, setShowFilters] = useState(false);

  const rides = useLoad(
    (client) => searchTrips(client, { fromHubIds: params.from.split(','), toHubIds: params.to.split(','), date, passengers }),
    [params.from, params.to, date, passengers],
    { enabled: !demoActive },
  );
  const liveChains = useLoad(
    (client) => fetchAvailableClaims(client, { passengers }).catch(() => [] as ChainClaim[]),
    [passengers],
    { enabled: !demoActive },
  );

  const data = demoActive ? demoRidesForDate(date) : rides.data;
  const chains = demoActive ? demoChains : (liveChains.data ?? []);

  const shownDirect = data === null || modeTab === 'tempo' || modeTab === 'chain' ? [] : applyRideFilters(data, filters);
  const shownChains = modeTab === 'direct' || modeTab === 'tempo' ? [] : chains;
  const extras = [...(filters.acOnly ? ['ac' as const] : []), ...(filters.dealsOnly ? ['deals' as const] : [])];
  const activeFilters = filters.times.length + extras.length + (filters.sort === NO_RIDE_FILTERS.sort ? 0 : 1);

  return (
    <Screen>
      <RouterStack.Screen options={{ title: `${shortPlace(params.fromLabel)} → ${shortPlace(params.toLabel)}` }} />

      {/* Compact route & date summary */}
      <View style={styles.summaryCard}>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.routeRow}>
            <Text style={styles.routeTitle} numberOfLines={1}>
              {shortPlace(params.fromLabel)}
            </Text>
            <Ionicons name="arrow-forward" size={16} color={colors.accent} />
            <Text style={styles.routeTitle} numberOfLines={1}>
              {shortPlace(params.toLabel)}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Ionicons name="calendar-outline" size={13} color={colors.textMuted} />
            <Text style={styles.metaText}>
              {formatDayLabel(date)} · {passengers === 1 ? '1 passenger' : `${passengers} passengers`}
            </Text>
          </View>
        </View>
        <Pressable onPress={() => router.back()} style={styles.editSearchBtn} accessibilityLabel="Edit search">
          <Ionicons name="create-outline" size={17} color={colors.primary} />
        </Pressable>
      </View>

      {/* Fixed-height horizontal tab & filter bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipScrollWrap}
        contentContainerStyle={styles.chipRow}
      >
        {MODE_TABS.map((t) => (
          <Chip key={t.value} label={t.label} selected={modeTab === t.value} onPress={() => setModeTab(t.value)} />
        ))}
        <Chip
          label={activeFilters === 0 ? 'Filters' : `Filters · ${activeFilters}`}
          selected={showFilters}
          onPress={() => setShowFilters(!showFilters)}
          role="button"
        />
      </ScrollView>

      {showFilters && (
        <Card soft>
          <ChoiceChips label="Sort" options={SORTS} selected={filters.sort} onSelect={(sort) => setFilters({ ...filters, sort })} />
          <MultiChoiceChips
            label="Pickup time"
            options={TIME_OF_DAY}
            selected={filters.times}
            onToggle={(t: TimeOfDay) =>
              setFilters({ ...filters, times: filters.times.includes(t) ? filters.times.filter((x) => x !== t) : [...filters.times, t] })
            }
          />
          <MultiChoiceChips
            label="Only"
            options={EXTRAS}
            selected={extras}
            onToggle={(e) => setFilters(e === 'ac' ? { ...filters, acOnly: !filters.acOnly } : { ...filters, dealsOnly: !filters.dealsOnly })}
          />
        </Card>
      )}

      <ErrorBanner message={demoActive ? null : rides.error} />
      {data === null && modeTab !== 'chain' ? (
        rides.error === null && <ActivityIndicator color={colors.primary} accessibilityLabel="Searching" />
      ) : modeTab === 'tempo' ? (
        <Card>
          <Notice icon="bus-outline">
            <Stack gap="xs">
              <AppText variant="label">Tempo travellers are booked as a whole vehicle</AppText>
              <AppText variant="small" tone="secondary">
                {BRAND.name} does not offer whole-vehicle bookings yet. Cars with up to 6 seats are booked seat by seat.
              </AppText>
            </Stack>
          </Notice>
          <Button label="Show available cars" onPress={() => setModeTab('all')} />
        </Card>
      ) : shownDirect.length === 0 && shownChains.length === 0 ? (
        <Card>
          <AppText variant="heading">{data?.length === 0 ? 'No direct rides with free seats on this day' : 'No rides match these filters'}</AppText>
          {data?.length === 0 ? (
            <Button label={`Try ${formatDayLabel(addDays(date, 1))}`} variant="secondary" onPress={() => setDate(addDays(date, 1))} />
          ) : (
            <Button label="Clear filters" variant="secondary" onPress={() => setFilters({ ...NO_RIDE_FILTERS, sort: filters.sort })} />
          )}
          {data?.length === 0 && date > indiaToday() && (
            <Button label={`Try ${formatDayLabel(addDays(date, -1))}`} variant="quiet" onPress={() => setDate(addDays(date, -1))} />
          )}
          <Button label="Request a Chain Ride instead" onPress={() => router.push('/chain/create')} icon="git-network-outline" />
        </Card>
      ) : (
        <>
          {shownDirect.length > 0 && (
            <Stack gap="md">
              <AppText variant="small" tone="muted">
                {shownDirect.length === 1 ? '1 direct car' : `${shownDirect.length} direct cars`} ·{' '}
                {filters.sort === 'cheapest' ? 'cheapest first' : 'earliest first'}
              </AppText>
              {shownDirect.map((ride, idx) => (
                <RideCard
                  key={ride.trip_id}
                  ride={ride}
                  isBest={idx === 0}
                  onPress={() =>
                    router.push({
                      pathname: '/trip/[id]',
                      params: { id: ride.trip_id, pickup: ride.pickup_stop_id, drop: ride.drop_stop_id, passengers: String(passengers) },
                    })
                  }
                />
              ))}
            </Stack>
          )}

          {shownChains.length > 0 && (
            <Stack gap="md">
              <View style={styles.chainHeader}>
                <AppText variant="heading">Connected Chain Rides</AppText>
                <Pressable onPress={() => router.push('/chain/create')}>
                  <AppText variant="label" tone="accent">
                    + Custom route
                  </AppText>
                </Pressable>
              </View>
              {shownChains.map((claim) => (
                <ChainCard
                  key={claim.id}
                  claim={claim}
                  onPress={() => router.push({ pathname: '/chain/[id]', params: { id: claim.id } })}
                />
              ))}
            </Stack>
          )}
        </>
      )}
    </Screen>
  );
}

function RideCard({ ride, isBest, onPress }: { ride: RideResult; isBest: boolean; onPress: () => void }) {
  const pickup = new Date(ride.pickup_at);
  const drop = new Date(ride.drop_at);
  const deal = rideDeal(ride);
  const meta = DEMO_RIDE_META[ride.trip_id];
  const duration = meta?.durationDisplay ?? durationLabel(pickup, drop);
  // Distance and stops exist only in demo data; real rides do not have them yet, so nothing is invented.
  const distanceKm = meta?.distanceKm ?? null;
  // The average shows from MIN_RATINGS_SHOWN ratings (D101); before that, "New on Doorway".
  const rating = ratingSummary(ride.driver_rating, ride.driver_rating_count);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${ride.vehicle_make} ${ride.vehicle_model}, ${formatINR(ride.min_price_paise)} per seat, ${seatsLeftLabel(ride.seats_left)}`}
      style={({ pressed }) => [styles.rideCard, pressed && styles.pressed]}
    >
      {/* Top tag + seats left */}
      <View style={styles.cardTagsRow}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <View style={[styles.tagPill, isBest ? styles.tagMint : styles.tagNeutral]}>
            <Text style={[styles.tagText, isBest && { color: '#0B4D3F' }]}>{meta?.tag ?? (isBest ? 'Best Match' : 'Shared')}</Text>
          </View>
          {ride.has_ac && (
            <View style={[styles.tagPill, styles.tagNeutral]}>
              <Text style={styles.tagText}>AC</Text>
            </View>
          )}
        </View>
        <StatusBadge label={ride.is_own_trip ? 'Your trip' : seatsLeftLabel(ride.seats_left)} tone={ride.seats_left <= 2 ? 'waiting' : 'good'} />
      </View>

      {/* Main car image + time/route + price */}
      <View style={styles.cardMiddle}>
        <Image source={CAR_SIDE} style={styles.carImg} resizeMode="contain" />

        <View style={styles.midInfo}>
          <Text style={styles.vehicleTitle} numberOfLines={1}>
            {ride.vehicle_make} {ride.vehicle_model}
          </Text>
          <Text style={styles.timeLine}>
            {indiaTime(pickup)} → {indiaTime(drop)} <Text style={styles.mutedInline}>({duration})</Text>
          </Text>
          {distanceKm !== null && (
            <Text style={styles.kmLine}>
              {distanceKm} km · {meta?.stopsCount === 0 ? 'Direct' : `${meta?.stopsCount ?? 1} stop(s)`}
            </Text>
          )}
        </View>

        <View style={styles.priceCol}>
          <Text style={styles.priceBig}>{formatINR(ride.min_price_paise)}</Text>
          <Text style={styles.perSeat}>per seat</Text>
          {deal !== null && (
            <View style={styles.saveTag}>
              <Text style={styles.saveTagText}>
                Save {formatINR(deal.savingPaise)} on the regular {formatINR(deal.comparedWithPaise)}
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* Amenities row */}
      <View style={styles.amenityRow}>
        <View style={styles.amenityBadge}>
          <Ionicons name="navigate-outline" size={12} color={colors.accentInk} />
          <Text style={styles.amenityText}>Live GPS</Text>
        </View>
        <View style={styles.amenityBadge}>
          <Ionicons name="briefcase-outline" size={12} color={colors.accentInk} />
          <Text style={styles.amenityText}>Luggage</Text>
        </View>
        <View style={styles.amenityBadge}>
          <Ionicons name="refresh-outline" size={12} color={colors.accentInk} />
          <Text style={styles.amenityText}>Free cancel 24h+</Text>
        </View>
      </View>

      <View style={styles.cardDivider} />

      {/* Driver row */}
      <View style={styles.driverFoot}>
        <Avatar name={ride.driver_name} />
        <View style={{ flex: 1 }}>
          <Text style={styles.driverName}>{ride.driver_name}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {rating === null ? (
              <Text style={styles.mutedInline}>New on {BRAND.name}</Text>
            ) : (
              <>
                <Ionicons name="star" size={12} color={colors.accent} />
                <Text style={styles.ratingText}>{rating}</Text>
              </>
            )}
            <Text style={styles.mutedInline}>· Verified</Text>
          </View>
        </View>
        <View style={styles.selectPill}>
          <Text style={styles.selectPillText}>{ride.is_own_trip ? 'View' : 'Select Seats'}</Text>
          <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
        </View>
      </View>
    </Pressable>
  );
}

function ChainCard({ claim, onPress }: { claim: ChainClaim; onPress: () => void }) {
  const hops = claim.waypoint_names?.join(' → ') ?? `${claim.origin_name ?? 'Origin'} → ${claim.destination_name ?? 'Destination'}`;
  const isReady = claim.status === 'active';
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.chainCard, pressed && styles.pressed]} accessibilityRole="button">
      <View style={styles.chainTopRow}>
        <View style={styles.chainPill}>
          <Ionicons name="git-network-outline" size={13} color={colors.onPrimary} />
          <Text style={styles.chainPillText}>{claim.segments_count} Driver Legs</Text>
        </View>
        <StatusBadge label={isReady ? `${claim.available_seats} seats left` : 'Waiting drivers'} tone={isReady ? 'good' : 'waiting'} />
        <Text style={styles.priceBig}>{formatINR(claim.price_paise)}</Text>
      </View>

      <Text style={styles.chainTitle}>{hops}</Text>
      <Text style={styles.kmLine}>
        {claim.transfer_wait ?? 'Hub transfer included'} · {claim.total_duration ?? 'Multi-leg'}
      </Text>

      <Button label={isReady ? 'View Chain Journey' : 'View Route Claim'} variant="secondary" compact onPress={onPress} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F4F8F7',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: '#E1ECE9',
  },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  routeTitle: { fontSize: 16, fontWeight: '800', color: colors.text, flexShrink: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 12.5, color: colors.textMuted, fontWeight: '500' },
  editSearchBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipScrollWrap: { flexGrow: 0, flexShrink: 0 },
  chipRow: { gap: spacing.sm, alignItems: 'center', paddingVertical: 2 },
  rideCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0B2821',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  cardTagsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tagPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill },
  tagMint: { backgroundColor: '#E6F7F2' },
  tagNeutral: { backgroundColor: '#F2F5F4' },
  tagText: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  cardMiddle: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  carImg: { width: 84, height: 50 },
  midInfo: { flex: 1, gap: 2 },
  vehicleTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  timeLine: { fontSize: 13.5, fontWeight: '700', color: colors.text },
  kmLine: { fontSize: 12, color: colors.textMuted },
  mutedInline: { fontWeight: '500', color: colors.textMuted, fontSize: 12 },
  priceCol: { alignItems: 'flex-end', gap: 1 },
  priceBig: { fontSize: 19, fontWeight: '800', color: colors.text },
  perSeat: { fontSize: 11, color: colors.textMuted },
  saveTag: {
    marginTop: 3,
    backgroundColor: '#E6F7F2',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  saveTagText: { fontSize: 11, fontWeight: '700', color: '#0B4D3F' },
  amenityRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  amenityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.soft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  amenityText: { fontSize: 11, fontWeight: '600', color: colors.accentInk },
  cardDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  driverFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  driverName: { fontSize: 13.5, fontWeight: '700', color: colors.text },
  ratingText: { fontSize: 12, fontWeight: '700', color: colors.text },
  selectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0B4D3F',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  selectPillText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  chainHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xs },
  chainCard: {
    backgroundColor: colors.soft,
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: '#D4E6E2',
  },
  chainTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  chainPillText: { fontSize: 11, fontWeight: '700', color: colors.onPrimary },
  chainTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  pressed: { opacity: 0.72 },
});
