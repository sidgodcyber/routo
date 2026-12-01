import { fetchPlaces } from '@routo/mobile';
import { MAX_PASSENGERS, type SearchErrors, indiaToday, parseSearch, placeOptions, upcomingDays } from '@routo/shared';
import { AppText, Button, Card, ChoiceChips, ErrorBanner, LoadingScreen, MessageScreen, PlacePicker, Screen, Stack, Stepper } from '@routo/ui';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useLoad } from '../../lib/use-load.ts';

/** Home: where from, where to, which day, how many people. */
export default function Home() {
  const router = useRouter();
  const places = useLoad((client) => fetchPlaces(client), []);
  const from = useMemo(() => placeOptions(places.data?.from ?? []), [places.data]);
  const to = useMemo(() => placeOptions(places.data?.to ?? []), [places.data]);
  const days = useMemo(() => upcomingDays(new Date(), 14), []);

  const [fromKey, setFromKey] = useState<string>();
  const [toKey, setToKey] = useState<string>();
  const [date, setDate] = useState<string>(indiaToday());
  const [passengers, setPassengers] = useState(1);
  const [errors, setErrors] = useState<SearchErrors>({});

  if (places.data === null) {
    return places.error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Could not load places" body={places.error} actionLabel="Try again" onAction={() => void places.reload()} />
    );
  }

  const fromPlace = from.find((p) => p.key === fromKey);
  const toPlace = to.find((p) => p.key === toKey);
  // Swapping works when each place is also offered the other way.
  const swapped = { from: from.find((p) => p.key === toKey), to: to.find((p) => p.key === fromKey) };

  function search() {
    const parsed = parseSearch({ from: fromPlace, to: toPlace, date, passengers });
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    router.push({
      pathname: '/rides',
      params: {
        from: parsed.query.fromHubIds.join(','),
        to: parsed.query.toHubIds.join(','),
        fromLabel: fromPlace!.label,
        toLabel: toPlace!.label,
        date,
        passengers: String(passengers),
      },
    });
  }

  return (
    <Screen>
      <Stack gap="lg">
        <AppText variant="title">Find a ride</AppText>
        <ErrorBanner message={places.error} />
        <Card>
          <PlacePicker
            label="From"
            placeholder="Choose a pickup point"
            options={from}
            selected={fromPlace}
            onSelect={setFromKey}
            error={errors.from}
          />
          {swapped.from !== undefined && swapped.to !== undefined && (
            <Button
              label="Swap from and to"
              variant="quiet"
              onPress={() => {
                setFromKey(swapped.from!.key);
                setToKey(swapped.to!.key);
              }}
            />
          )}
          <PlacePicker label="To" placeholder="Choose a drop point" options={to} selected={toPlace} onSelect={setToKey} error={errors.to} />
        </Card>
        <Card>
          <ChoiceChips label="Day" options={days} selected={date} onSelect={setDate} error={errors.date} horizontal />
          <Stepper label="Passengers" value={passengers} min={1} max={MAX_PASSENGERS} onChange={setPassengers} unit={['passenger', 'passengers']} />
        </Card>
        <Button label="Search rides" onPress={search} />
      </Stack>
    </Screen>
  );
}
