import { searchTrips } from '@routo/mobile';
import {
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
import { AppText, Button, Card, ChoiceChips, ErrorBanner, MultiChoiceChips, Screen, Stack, StatusBadge, colors } from '@routo/ui';
import { Stack as RouterStack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useLoad } from '../lib/use-load.ts';

const EXTRAS = [
  { value: 'ac', label: 'AC only' },
  { value: 'deals', label: 'Return deals' },
] as const;
const SORTS: { value: RideSort; label: string }[] = [
  { value: 'earliest', label: 'Earliest' },
  { value: 'cheapest', label: 'Cheapest' },
];

/** The rides found for a search, with filters. */
export default function Rides() {
  const router = useRouter();
  const params = useLocalSearchParams<{ from: string; to: string; fromLabel: string; toLabel: string; date: string; passengers: string }>();
  const passengers = Number(params.passengers);
  const [date, setDate] = useState(params.date);
  const [filters, setFilters] = useState<RideFilters>(NO_RIDE_FILTERS);

  const rides = useLoad(
    (client) =>
      searchTrips(client, { fromHubIds: params.from.split(','), toHubIds: params.to.split(','), date, passengers }),
    [params.from, params.to, date, passengers],
  );

  const shown = rides.data === null ? [] : applyRideFilters(rides.data, filters);
  const extras = [...(filters.acOnly ? ['ac' as const] : []), ...(filters.dealsOnly ? ['deals' as const] : [])];
  const title = `${params.fromLabel} to ${params.toLabel}`;

  return (
    <Screen>
      <RouterStack.Screen options={{ title: formatDayLabel(date) }} />
      <Stack gap="lg">
        <View>
          <AppText variant="heading">{title}</AppText>
          <AppText tone="muted">
            {formatDayLabel(date)} · {passengers === 1 ? '1 passenger' : `${passengers} passengers`}
          </AppText>
        </View>
        <ErrorBanner message={rides.error} />
        {rides.data === null ? (
          rides.error === null && <ActivityIndicator color={colors.primary} accessibilityLabel="Searching" />
        ) : (
          <>
            {rides.data.length > 0 && (
              <Card>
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
            {shown.length === 0 ? (
              <Card>
                <AppText variant="label">
                  {rides.data.length === 0 ? 'No rides with free seats on this day.' : 'No rides match these filters.'}
                </AppText>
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
              shown.map((ride) => (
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
              ))
            )}
          </>
        )}
      </Stack>
    </Screen>
  );
}

function RideCard({ ride, onPress }: { ride: RideResult; onPress: () => void }) {
  const pickup = new Date(ride.pickup_at);
  const drop = new Date(ride.drop_at);
  const deal = rideDeal(ride);
  const price = ride.min_price_paise === ride.max_price_paise ? formatINR(ride.min_price_paise) : `from ${formatINR(ride.min_price_paise)}`;
  const vehicle = [`${ride.vehicle_make} ${ride.vehicle_model}`, ride.vehicle_color, ride.has_ac ? 'AC' : 'Non-AC'].filter(Boolean).join(' · ');
  const rating =
    ride.driver_rating_count > 0 && ride.driver_rating !== null ? `★ ${Number(ride.driver_rating).toFixed(1)} (${ride.driver_rating_count})` : 'New on Routo';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${ride.is_own_trip ? 'Your trip. ' : ''}${indiaTime(pickup)} from ${ride.pickup_hub_name}, arriving ${indiaTime(drop)} at ${ride.drop_hub_name}, ${price}, ${seatsLeftLabel(ride.seats_left)}`}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Card>
        <View style={styles.top}>
          <View style={styles.fill}>
            <AppText variant="heading">
              {indiaTime(pickup)} → {indiaTime(drop)}
            </AppText>
            <AppText variant="small" tone="muted">
              {durationLabel(pickup, drop)}
            </AppText>
          </View>
          <View style={styles.right}>
            <AppText variant="heading">{price}</AppText>
            {ride.is_own_trip ? (
              <StatusBadge label="Your trip" tone="neutral" />
            ) : (
              <StatusBadge label={seatsLeftLabel(ride.seats_left)} tone={ride.seats_left <= 2 ? 'waiting' : 'good'} />
            )}
          </View>
        </View>
        <View>
          <AppText>{ride.pickup_hub_name}</AppText>
          <AppText tone="muted">to {ride.drop_hub_name}</AppText>
        </View>
        {deal !== null && (
          <AppText variant="small" tone="accent">
            Return deal: {formatINR(deal.pricePaise)} instead of the regular {formatINR(deal.comparedWithPaise)}
          </AppText>
        )}
        <AppText variant="small" tone="muted">
          {vehicle} · {ride.driver_name}, {rating}
        </AppText>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  right: { alignItems: 'flex-end', gap: 4 },
  pressed: { opacity: 0.7 },
});
