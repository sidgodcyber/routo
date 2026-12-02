import { fetchTripView } from '@routo/mobile';
import { type MapSeat, formatDayLabel, formatINR, indiaDate, indiaTime, rideDeal, stillChoosable, toggleSeat } from '@routo/shared';
import {
  AppText,
  BottomBar,
  Button,
  Card,
  ChoiceChips,
  ErrorBanner,
  LoadingScreen,
  MessageScreen,
  Notice,
  PriceTag,
  Screen,
  SeatMap,
  VehicleThumb,
  VerifiedBadge,
  spacing,
} from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLoad } from '../../../lib/use-load.ts';

/** How often the seat map is read again while open, so seats others take turn grey. */
const SEAT_REFRESH_MS = 10_000;

/** One trip: where to get on and off, and the seat map. */
export default function Trip() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; pickup?: string; drop?: string; passengers?: string }>();
  const passengers = Number(params.passengers ?? '1');
  const view = useLoad((client) => fetchTripView(client, params.id), [params.id], { refreshMs: SEAT_REFRESH_MS });

  const [pickup, setPickup] = useState(params.pickup);
  const [drop, setDrop] = useState(params.drop);
  const [chosen, setChosen] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  if (view.data === null) {
    return view.error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Could not load this trip" body={view.error} actionLabel="Try again" onAction={() => void view.reload()} />
    );
  }

  const { listing, stops, seats } = view.data;
  const pickups = stops.filter((s) => s.kind === 'pickup');
  const pickupStop = pickups.find((s) => s.id === pickup);
  const drops = stops.filter((s) => s.kind === 'drop' && (pickupStop === undefined || s.scheduled_at > pickupStop.scheduled_at));
  const dropStop = drops.find((s) => s.id === drop);
  // Seats someone else took since they were chosen drop out of the choice by themselves.
  const picked = stillChoosable(chosen, seats);
  const total = picked.reduce((sum, s) => sum + s.price_paise, 0);
  const deal = seats.length === 0 ? null : rideDeal({ ...listing, min_price_paise: Math.min(...seats.map((s) => s.price_paise)) });
  const closed = new Date(listing.booking_closes_at) <= new Date() || listing.status !== 'scheduled';
  const bookable = !listing.is_own_trip && !closed;

  function tap(seat: MapSeat) {
    const next = toggleSeat(picked.map((s) => s.seat_id), seat, passengers);
    setChosen(next.chosen);
    setProblem(next.problem);
  }

  function next() {
    if (pickupStop === undefined || dropStop === undefined) {
      setProblem('Choose where you get on and off.');
      return;
    }
    if (picked.length !== passengers) {
      setProblem(passengers === 1 ? 'Choose a seat.' : `Choose ${passengers} seats.`);
      return;
    }
    router.push({
      pathname: '/trip/[id]/passengers',
      params: { id: listing.trip_id, pickup: pickupStop.id, drop: dropStop.id, seats: picked.map((s) => s.seat_id).join(',') },
    });
  }

  const vehicleLine = [listing.vehicle_color, listing.has_ac ? 'AC' : 'Non-AC'].filter(Boolean).join(' · ');
  const chosenLine =
    picked.length === 0
      ? passengers === 1
        ? 'Choose a seat'
        : `Choose ${passengers} seats`
      : `${picked.length === 1 ? '1 seat' : `${picked.length} seats`} selected: ${picked.map((s) => s.seat_code).join(', ')}`;

  return (
    <Screen
      footer={
        bookable ? (
          <BottomBar>
            <ErrorBanner message={problem ?? view.error} />
            <View style={styles.barRow}>
              <View style={styles.fill}>
                <AppText variant="small" tone="secondary">
                  {chosenLine}
                </AppText>
                <AppText variant="caption" tone="muted">
                  Total, GST included
                </AppText>
              </View>
              <PriceTag amount={formatINR(total)} large />
            </View>
            <Button label="Continue" onPress={next} icon="arrow-forward" />
          </BottomBar>
        ) : undefined
      }
    >
      <Card>
        <View style={styles.vehicleRow}>
          <VehicleThumb kind="car" large />
          <View style={styles.fill}>
            <AppText variant="heading">
              {listing.vehicle_make} {listing.vehicle_model}
            </AppText>
            <AppText variant="caption" tone="muted">
              {vehicleLine}
            </AppText>
            <AppText variant="small" tone="secondary">
              {listing.driver_name}
            </AppText>
            <VerifiedBadge />
          </View>
        </View>
        <AppText variant="small" tone="secondary">
          {listing.origin_city} to {listing.dest_city} · {formatDayLabel(indiaDate(new Date(listing.departure_at)))}
        </AppText>
      </Card>

      {deal !== null && (
        <AppText variant="small" tone="accent">
          Return deal: from {formatINR(deal.pricePaise)} instead of the regular {formatINR(deal.comparedWithPaise)}
        </AppText>
      )}
      {listing.notes !== null && listing.notes.trim() !== '' && (
        <Notice icon="chatbox-ellipses-outline">
          <AppText variant="label">From the driver</AppText>
          <AppText variant="small" tone="secondary">
            {listing.notes}
          </AppText>
        </Notice>
      )}

      {listing.is_own_trip ? (
        // A driver sees their own listing as passengers do, but cannot book it (D69).
        <>
          <Notice icon="person-circle-outline">
            <AppText variant="label">Your trip</AppText>
            <AppText variant="small" tone="secondary">
              You can&apos;t book seats on your own trip.
            </AppText>
          </Notice>
          <AppText variant="heading">Seats as passengers see them</AppText>
          <SeatMap seats={seats} chosen={[]} onTapSeat={() => {}} formatPrice={formatINR} readOnly />
        </>
      ) : closed ? (
        <Notice icon="lock-closed-outline">Bookings for this trip have closed.</Notice>
      ) : (
        <>
          <ChoiceChips
            label="Get on at"
            options={pickups.map((s) => ({ value: s.id, label: `${indiaTime(new Date(s.scheduled_at))} ${s.hubName}` }))}
            selected={pickup}
            onSelect={(id) => {
              setPickup(id);
              setProblem(null);
            }}
          />
          <ChoiceChips
            label="Get off at"
            options={drops.map((s) => ({ value: s.id, label: `${indiaTime(new Date(s.scheduled_at))} ${s.hubName}` }))}
            selected={dropStop?.id}
            onSelect={(id) => {
              setDrop(id);
              setProblem(null);
            }}
          />
          <AppText variant="heading">{passengers === 1 ? 'Choose your seat' : `Choose ${passengers} seats`}</AppText>
          <SeatMap seats={seats} chosen={picked.map((s) => s.seat_id)} onTapSeat={tap} formatPrice={formatINR} />
          {seats.some((s) => s.women_only && s.state === 'available') && (
            <AppText variant="small" tone="muted">
              Seats marked with the woman symbol are next to a woman who asked for women-only neighbours.
            </AppText>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: 2 },
  vehicleRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
