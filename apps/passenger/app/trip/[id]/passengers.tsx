import { fetchSeatMap, holdSeats, useAction, useSession } from '@routo/mobile';
import { type PassengerErrors, type PassengerInput, canChoose, formatINR, nextToDriver, parsePassengers, passengerInputs } from '@routo/shared';
import {
  AppText,
  BottomBar,
  Button,
  Card,
  ChoiceChips,
  ErrorBanner,
  GENDER_CHOICES,
  LoadingScreen,
  MessageScreen,
  PriceTag,
  Screen,
  Stack,
  SwitchRow,
  TextField,
  ValueRow,
} from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLoad } from '../../../lib/use-load.ts';

/** Who sits in each chosen seat; then the seats are held. */
export default function Passengers() {
  const router = useRouter();
  const { client, account } = useSession();
  const params = useLocalSearchParams<{ id: string; pickup: string; drop: string; seats: string }>();
  const seatIds = params.seats.split(',');
  const map = useLoad((c) => fetchSeatMap(c, params.id), [params.id]);
  const { busy, error, run } = useAction();

  const [inputs, setInputs] = useState<PassengerInput[]>([]);
  const [errors, setErrors] = useState<PassengerErrors[]>([]);

  const seats = (map.data ?? []).filter((s) => seatIds.includes(s.seat_id)).sort((a, b) => a.seat_no - b.seat_no);

  // The first seat starts with the account holder's own name and gender.
  useEffect(() => {
    if (inputs.length === 0 && seats.length > 0) {
      setInputs(passengerInputs(seats, { full_name: account?.full_name ?? null, gender: account?.gender ?? null }));
    }
  }, [seats, inputs.length, account]);

  if (map.data === null) {
    return map.error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Could not load the seats" body={map.error} actionLabel="Try again" onAction={() => void map.reload()} />
    );
  }

  const gone = seats.filter((s) => !canChoose(s));
  if (gone.length > 0 || seats.length !== seatIds.length) {
    return (
      <MessageScreen
        title="Someone was quicker"
        body={`${gone.map((s) => `Seat ${s.seat_code}`).join(' and ') || 'A seat you chose'} was just taken. Choose another seat.`}
        actionLabel="Choose seats again"
        onAction={() => router.back()}
      />
    );
  }

  const update = (i: number, change: Partial<PassengerInput>) =>
    setInputs((all) => all.map((p, j) => (j === i ? { ...p, ...change, ...(change.gender !== undefined && change.gender !== 'female' && { womenOnlyNeighbours: false }) } : p)));

  function hold() {
    const parsed = parsePassengers(inputs, seats);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors([]);
    void run(async () => {
      const bookingId = await holdSeats(client, { tripId: params.id, pickupStopId: params.pickup, dropStopId: params.drop, passengers: parsed.passengers });
      router.replace({ pathname: '/booking/[id]', params: { id: bookingId } });
    });
  }

  const total = seats.reduce((sum, s) => sum + s.price_paise, 0);
  const taken = error !== null && error.includes('taken');

  return (
    <Screen
      footer={
        <BottomBar>
          <ErrorBanner message={error} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <AppText variant="small" tone="secondary">
              {seats.length === 1 ? '1 seat' : `${seats.length} seats`}, GST included
            </AppText>
            <PriceTag amount={formatINR(total)} large />
          </View>
          {taken ? (
            <Button label="Choose other seats" onPress={() => router.back()} />
          ) : (
            <Button label={seats.length === 1 ? 'Hold this seat' : `Hold these ${seats.length} seats`} onPress={hold} busy={busy} icon="arrow-forward" />
          )}
        </BottomBar>
      }
    >
      <Stack gap="lg">
        <Stack gap="xs">
          <AppText variant="title">Who is travelling?</AppText>
          <AppText tone="secondary">The driver sees these names on the passenger list.</AppText>
        </Stack>
        {inputs.map((p, i) => {
          const seat = seats[i]!;
          const e = errors[i] ?? {};
          return (
            <Card key={p.seatId}>
              <ValueRow label={`Seat ${seat.seat_code}${nextToDriver(seat) ? ' · next to the driver' : ''}${seat.women_only ? ' · women only' : ''}`} value={formatINR(seat.price_paise)} strong />
              <TextField
                label={i === 0 ? 'Name' : `Passenger ${i + 1}'s name`}
                value={p.name}
                onChangeText={(name) => update(i, { name })}
                error={e.name}
                autoCapitalize="words"
              />
              <ChoiceChips label="Gender" options={GENDER_CHOICES} selected={p.gender} onSelect={(gender) => update(i, { gender })} error={e.gender} />
              {p.gender === 'female' && (
                <SwitchRow
                  label="Women passengers only next to me"
                  hint="Seats beside this one are then kept for women."
                  value={p.womenOnlyNeighbours}
                  onValueChange={(womenOnlyNeighbours) => update(i, { womenOnlyNeighbours })}
                />
              )}
            </Card>
          );
        })}
        <AppText variant="small" tone="muted">
          Seats are held for a few minutes while you pay. Nobody else can take them in that time.
        </AppText>
      </Stack>
    </Screen>
  );
}
