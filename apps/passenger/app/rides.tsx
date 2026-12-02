import { searchTrips } from '@routo/mobile';
import {
  BRAND,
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
  Button,
  Card,
  Chip,
  ChoiceChips,
  ErrorBanner,
  Icon,
  JourneyStrip,
  MultiChoiceChips,
  Notice,
  PriceTag,
  RatingPlaceholder,
  Screen,
  Stack,
  StatusBadge,
  VehicleThumb,
  VerifiedBadge,
  colors,
  spacing,
} from '@routo/ui';
import { Stack as RouterStack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useLoad } from '../lib/use-load.ts';

const EXTRAS = [
  { value: 'ac', label: 'AC only' },
  { value: 'deals', label: 'Return deals' },
] as const;
const SORTS: { value: RideSort; label: string }[] = [
  { value: 'earliest', label: 'Earliest' },
  { value: 'cheapest', label: 'Cheapest' },
];

/**
 * Seat-by-seat booking is only for vehicles with at most 6 passenger seats
 * (rule 1). Tempo travellers are whole-vehicle only (rule 2), which is not
 * offered yet, so their chip explains that instead of listing them.
 */
type VehicleType = 'all' | 'cars' | 'tempo';
const VEHICLE_TYPES: { value: VehicleType; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'cars', label: 'Cars' },
  { value: 'tempo', label: 'Tempo travellers' },
];

/** The rides found for a search, with filters. */
export default function Rides() {
  const router = useRouter();
  const params = useLocalSearchParams<{ from: string; to: string; fromLabel: string; toLabel: string; date: string; passengers: string }>();
  const passengers = Number(params.passengers);
  const [date, setDate] = useState(params.date);
  const [filters, setFilters] = useState<RideFilters>(NO_RIDE_FILTERS);
  const [vehicleType, setVehicleType] = useState<VehicleType>('all');
  const [showFilters, setShowFilters] = useState(false);

  const rides = useLoad(
    (client) =>
      searchTrips(client, { fromHubIds: params.from.split(','), toHubIds: params.to.split(','), date, passengers }),
    [params.from, params.to, date, passengers],
  );

  // Every seat-bookable trip is in a car of up to 6 seats, so "All" and "Cars" show the same rides.
  const shown = rides.data === null || vehicleType === 'tempo' ? [] : applyRideFilters(rides.data, filters);
  const extras = [...(filters.acOnly ? ['ac' as const] : []), ...(filters.dealsOnly ? ['deals' as const] : [])];
  const activeFilters = filters.times.length + extras.length + (filters.sort === NO_RIDE_FILTERS.sort ? 0 : 1);

  return (
    <Screen>
      <RouterStack.Screen options={{ title: formatDayLabel(date) }} />
      <View style={styles.header}>
        <View style={styles.route}>
          <AppText variant="title" numberOfLines={1}>
            {params.fromLabel}
          </AppText>
          <Icon name="arrow-forward" color={colors.accent} />
          <AppText variant="title" numberOfLines={1}>
            {params.toLabel}
          </AppText>
        </View>
        <View style={styles.meta}>
          <Icon name="calendar-outline" size="sm" />
          <AppText variant="small" tone="secondary">
            {formatDayLabel(date)} · {passengers === 1 ? '1 passenger' : `${passengers} passengers`}
          </AppText>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {VEHICLE_TYPES.map((t) => (
          <Chip key={t.value} label={t.label} selected={vehicleType === t.value} onPress={() => setVehicleType(t.value)} />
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

      <ErrorBanner message={rides.error} />
      {rides.data === null ? (
        rides.error === null && <ActivityIndicator color={colors.primary} accessibilityLabel="Searching" />
      ) : vehicleType === 'tempo' ? (
        <Notice icon="bus-outline">
          <Stack gap="xs">
            <AppText variant="label">Tempo travellers are booked as a whole vehicle</AppText>
            <AppText variant="small" tone="secondary">
              {BRAND.name} does not offer whole-vehicle bookings yet. Cars with up to 6 seats are booked seat by seat.
            </AppText>
          </Stack>
        </Notice>
      ) : shown.length === 0 ? (
        <Card>
          <AppText variant="heading">{rides.data.length === 0 ? 'No rides with free seats on this day' : 'No rides match these filters'}</AppText>
          {rides.data.length === 0 ? (
            <Button label={`Try ${formatDayLabel(addDays(date, 1))}`} variant="secondary" onPress={() => setDate(addDays(date, 1))} />
          ) : (
            <Button label="Clear filters" variant="secondary" onPress={() => setFilters({ ...NO_RIDE_FILTERS, sort: filters.sort })} />
          )}
          {rides.data.length === 0 && date > indiaToday() && (
            <Button label={`Try ${formatDayLabel(addDays(date, -1))}`} variant="quiet" onPress={() => setDate(addDays(date, -1))} />
          )}
        </Card>
      ) : (
        <>
          <AppText variant="small" tone="muted">
            {shown.length === 1 ? '1 ride' : `${shown.length} rides`}, {filters.sort === 'cheapest' ? 'cheapest first' : 'earliest first'}
          </AppText>
          {shown.map((ride) => (
            <RideCard
              key={ride.trip_id}
              ride={ride}
              onPress={() =>
                router.push({
                  pathname: '/trip/[id]',
                  params: { id: ride.trip_id, pickup: ride.pickup_stop_id, drop: ride.drop_stop_id, passengers: String(passengers) },
                })
              }
            />
          ))}
        </>
      )}
    </Screen>
  );
}

function RideCard({ ride, onPress }: { ride: RideResult; onPress: () => void }) {
  const pickup = new Date(ride.pickup_at);
  const drop = new Date(ride.drop_at);
  const deal = rideDeal(ride);
  const single = ride.min_price_paise === ride.max_price_paise;
  const vehicle = [ride.vehicle_color, ride.has_ac ? 'AC' : 'Non-AC'].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${ride.is_own_trip ? 'Your trip. ' : ''}${indiaTime(pickup)} from ${ride.pickup_hub_name}, arriving ${indiaTime(drop)} at ${ride.drop_hub_name}, ${single ? '' : 'from '}${formatINR(ride.min_price_paise)} a seat, ${seatsLeftLabel(ride.seats_left)}`}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Card>
        <View style={styles.cardTop}>
          <VehicleThumb kind="car" />
          <View style={styles.fill}>
            <AppText variant="heading" numberOfLines={1}>
              {ride.vehicle_make} {ride.vehicle_model}
            </AppText>
            <AppText variant="caption" tone="muted">
              {vehicle}
            </AppText>
            <View style={styles.trust}>
              <VerifiedBadge />
              <RatingPlaceholder rating={ride.driver_rating === null ? null : Number(ride.driver_rating)} count={ride.driver_rating_count} newLabel={`New on ${BRAND.name}`} />
            </View>
          </View>
          <View style={styles.price}>
            <PriceTag amount={single ? formatINR(ride.min_price_paise) : `from ${formatINR(ride.min_price_paise)}`} />
            <AppText variant="caption" tone="muted">
              per seat
            </AppText>
          </View>
        </View>

        <JourneyStrip
          from={{ time: indiaTime(pickup), place: ride.pickup_hub_name }}
          to={{ time: indiaTime(drop), place: ride.drop_hub_name }}
          duration={durationLabel(pickup, drop)}
        />

        {deal !== null && (
          <AppText variant="small" tone="accent">
            Return deal: {formatINR(deal.pricePaise)} instead of the regular {formatINR(deal.comparedWithPaise)}
          </AppText>
        )}

        <View style={styles.cardFoot}>
          {ride.is_own_trip ? (
            <StatusBadge label="Your trip" tone="neutral" />
          ) : (
            <StatusBadge label={seatsLeftLabel(ride.seats_left)} tone={ride.seats_left <= 2 ? 'waiting' : 'good'} />
          )}
          <AppText variant="small" tone="secondary">
            {ride.driver_name}
          </AppText>
        </View>
        <Button label={ride.is_own_trip ? 'View your trip' : 'Select seats'} variant="secondary" compact onPress={onPress} />
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: 2 },
  header: { gap: spacing.xs },
  route: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  chipRow: { gap: spacing.sm },
  cardTop: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  trust: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.xs },
  price: { alignItems: 'flex-end' },
  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pressed: { opacity: 0.7 },
});
