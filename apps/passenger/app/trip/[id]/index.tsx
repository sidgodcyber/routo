import { fetchTripView } from '@routo/mobile';
import { type MapSeat, formatDayLabel, formatINR, indiaDate, indiaTime, rideDeal, stillChoosable, toggleSeat } from '@routo/shared';
import { AppText, Button, Card, ChoiceChips, ErrorBanner, LoadingScreen, MessageScreen, Screen, SeatMap, Stack, ValueRow } from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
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

  const vehicle = [`${listing.vehicle_make} ${listing.vehicle_model}`, listing.vehicle_color, listing.has_ac ? 'AC' : 'Non-AC'].filter(Boolean).join(' · ');

  return (
    <Screen>
      <Stack gap="lg">
        <Stack gap="xs">
          <AppText variant="title">
            {listing.origin_city} to {listing.dest_city}
          </AppText>
          <AppText tone="muted">
            {formatDayLabel(indiaDate(new Date(listing.departure_at)))} · {vehicle}
          </AppText>
          <AppText tone="muted">Driver: {listing.driver_name}</AppText>
        </Stack>
        {deal !== null && (
          <AppText tone="accent">
            Return deal: from {formatINR(deal.pricePaise)} instead of the regular {formatINR(deal.comparedWithPaise)}
          </AppText>
        )}
        {listing.notes !== null && listing.notes.trim() !== '' && (
          <Card>
            <AppText variant="label">From the driver</AppText>
            <AppText>{listing.notes}</AppText>
          </Card>
        )}
        {listing.is_own_trip ? (
          // A driver sees their own listing as passengers do, but cannot book it (D69).
          <>
            <Card>
              <AppText variant="label">Your trip</AppText>
              <AppText>You can't book seats on your own trip.</AppText>
            </Card>
            <Card>
              <AppText variant="heading">Seats as passengers see them</AppText>
              <SeatMap seats={seats} chosen={[]} onTapSeat={() => {}} formatPrice={formatINR} readOnly />
            </Card>
          </>
        ) : closed ? (
          <Card>
            <AppText>Bookings for this trip have closed.</AppText>
          </Card>
        ) : (
          <>
            <Card>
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
            </Card>
            <Card>
              <AppText variant="heading">{passengers === 1 ? 'Choose your seat' : `Choose ${passengers} seats`}</AppText>
              <SeatMap seats={seats} chosen={picked.map((s) => s.seat_id)} onTapSeat={tap} formatPrice={formatINR} />
              {seats.some((s) => s.women_only && s.state === 'available') && (
                <AppText variant="small" tone="muted">
                  Seats marked Women are next to a woman who asked for women-only neighbours.
                </AppText>
              )}
            </Card>
            <ErrorBanner message={problem ?? view.error} />
            <Card>
              {picked.map((s) => (
                <ValueRow key={s.seat_id} label={`Seat ${s.seat_code}`} value={formatINR(s.price_paise)} />
              ))}
              <ValueRow label="Total, GST included" value={formatINR(total)} strong />
              <Button label="Continue" onPress={next} />
            </Card>
          </>
        )}
      </Stack>
    </Screen>
  );
}

