import { fetchPlaces } from '@routo/mobile';
import { BRAND, MAX_PASSENGERS, type SearchErrors, indiaToday, parseSearch, placeOptions, upcomingDays } from '@routo/shared';
import {
  AppText,
  Button,
  ChoiceChips,
  ErrorBanner,
  HeroImage,
  IconButton,
  LoadingScreen,
  MessageScreen,
  PlacePicker,
  Screen,
  Stepper,
  Wordmark,
  colors,
  radius,
  spacing,
} from '@routo/ui';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLoad } from '../../lib/use-load.ts';

/** How far the search card rides up over the picture. */
const OVERLAP = 56;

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
    <Screen padded={false}>
      <View style={styles.head}>
        <Wordmark height={28} name={BRAND.name} />
        <View style={styles.headline}>
          <AppText variant="display">Where are you going?</AppText>
          <AppText tone="secondary">Shared seats between cities, from verified drivers.</AppText>
        </View>
      </View>

      <HeroImage height={200} />

      <View style={styles.searchWrap}>
        <View style={styles.searchCard}>
          <ErrorBanner message={places.error} />
          <PlacePicker
            label="From"
            placeholder="Choose a pickup point"
            options={from}
            selected={fromPlace}
            onSelect={setFromKey}
            error={errors.from}
            icon="radio-button-on-outline"
          />
          <View style={styles.divider}>
            {swapped.from !== undefined && swapped.to !== undefined && (
              <View style={styles.swap}>
                <IconButton
                  icon="swap-vertical"
                  label="Swap from and to"
                  onPress={() => {
                    setFromKey(swapped.from!.key);
                    setToKey(swapped.to!.key);
                  }}
                />
              </View>
            )}
          </View>
          <PlacePicker label="To" placeholder="Choose a drop point" options={to} selected={toPlace} onSelect={setToKey} error={errors.to} />
          <View style={styles.rule} />
          <View style={styles.dayRow}>
            <ChoiceChips label="Day" hideLabel options={days} selected={date} onSelect={setDate} error={errors.date} horizontal />
          </View>
          <View style={styles.rule} />
          <Stepper label="Passengers" value={passengers} min={1} max={MAX_PASSENGERS} onChange={setPassengers} unit={['passenger', 'passengers']} />
          <View style={styles.action}>
            <Button label="Search rides" onPress={search} icon="arrow-forward" />
          </View>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.xl },
  headline: { gap: spacing.sm },
  searchWrap: { marginTop: -OVERLAP, paddingHorizontal: spacing.lg },
  searchCard: {
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
  },
  divider: { height: 1, backgroundColor: colors.border, marginLeft: 52, marginRight: spacing.md },
  swap: { position: 'absolute', right: spacing.md, top: -24, zIndex: 1 },
  rule: { height: 1, backgroundColor: colors.border, marginHorizontal: spacing.md },
  dayRow: { paddingVertical: spacing.md, paddingLeft: spacing.md },
  action: { padding: spacing.md, paddingTop: spacing.sm },
});
