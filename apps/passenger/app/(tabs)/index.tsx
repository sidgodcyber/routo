import Ionicons from '@expo/vector-icons/Ionicons';
import { fetchPlaces } from '@routo/mobile';
import { BRAND, MAX_PASSENGERS, type SearchErrors, indiaToday, parseSearch, placeOptions, upcomingDays } from '@routo/shared';
import {
  AppText,
  Button,
  Card,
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
import { type Href, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';
import { DEMO_HUBS } from '../../lib/demo-data.ts';
import { useLoad } from '../../lib/use-load.ts';

/** How far the search card rides up over the picture. */
const OVERLAP = 56;

const QUICK_ROUTES = [
  { label: 'Haldwani → Delhi', fromKey: 'hub:hub-haldwani-1', toKey: 'hub:hub-delhi-1' },
  { label: 'Kathgodam → Noida', fromKey: 'hub:hub-haldwani-2', toKey: 'hub:hub-noida-1' },
  { label: 'Rudrapur → Delhi', fromKey: 'hub:hub-rudrapur-1', toKey: 'hub:hub-delhi-2' },
] as const;

/** Home: where from, where to, which day, how many people + Chain Ride & quick corridors. */
export default function Home() {
  const router = useRouter();
  const { demoActive, chains } = useDemo();
  const places = useLoad((client) => fetchPlaces(client), [], { enabled: !demoActive });
  const hubs = demoActive ? DEMO_HUBS : places.data;
  const from = useMemo(() => placeOptions(hubs?.from ?? []), [hubs]);
  const to = useMemo(() => placeOptions(hubs?.to ?? []), [hubs]);
  const days = useMemo(() => upcomingDays(new Date(), 14), []);

  const [fromKey, setFromKey] = useState<string | undefined>(demoActive ? 'hub:hub-haldwani-1' : undefined);
  const [toKey, setToKey] = useState<string | undefined>(demoActive ? 'hub:hub-delhi-1' : undefined);
  const [date, setDate] = useState<string>(indiaToday());
  const [passengers, setPassengers] = useState(1);
  const [errors, setErrors] = useState<SearchErrors>({});

  if (!demoActive && places.data === null) {
    return places.error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Could not load places" body={places.error} actionLabel="Try again" onAction={() => void places.reload()} />
    );
  }

  const fromPlace = from.find((p) => p.key === fromKey);
  const toPlace = to.find((p) => p.key === toKey);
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

  function applyQuickRoute(qFrom: string, qTo: string) {
    const f = from.find((p) => p.key === qFrom) ?? from[0];
    const t = to.find((p) => p.key === qTo) ?? to[0];
    if (f) setFromKey(f.key);
    if (t) setToKey(t.key);
    setErrors({});
  }

  return (
    <Screen padded={false}>
      <View style={styles.head}>
        <Wordmark height={28} name={BRAND.name} />
        <View style={styles.headline}>
          <AppText variant="display">Where are you going?</AppText>
          <AppText tone="secondary">Shared seats &amp; connected chain rides from verified drivers.</AppText>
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

      {/* AbhiBus-style Popular Corridors */}
      <View style={styles.extraSection}>
        <AppText variant="label">Popular corridors</AppText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>
          {QUICK_ROUTES.map((q) => (
            <Pressable
              key={q.label}
              onPress={() => applyQuickRoute(q.fromKey, q.toKey)}
              style={({ pressed }) => [styles.quickPill, pressed && styles.pressed]}
            >
              <Ionicons name="trending-up-outline" size={14} color={colors.accentInk} />
              <Text style={styles.quickPillText}>{q.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Chain Ride Feature Card */}
        <Pressable
          onPress={() => router.push('/chain' as Href)}
          style={({ pressed }) => [pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Explore Chain Rides, multi-driver connected journeys"
        >
          <Card soft>
            <View style={styles.chainRow}>
              <View style={styles.chainIconBox}>
                <Ionicons name="git-network-outline" size={22} color={colors.onPrimary} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.chainBadgeRow}>
                  <AppText variant="heading">Chain Rides</AppText>
                  <View style={styles.chainTag}>
                    <Text style={styles.chainTagText}>{demoActive ? `${chains.length} active` : 'Multi-driver'}</Text>
                  </View>
                </View>
                <AppText variant="small" tone="secondary">
                  No direct cab? Book multi-driver segments or request a custom waypoint route.
                </AppText>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.primary} />
            </View>
          </Card>
        </Pressable>

        {/* AbhiBus-style Booking Perks / Trust Strip */}
        <View style={styles.trustGrid}>
          <View style={styles.trustItem}>
            <Ionicons name="shield-checkmark-outline" size={18} color={colors.accentInk} />
            <Text style={styles.trustText}>Verified commercial cabs</Text>
          </View>
          <View style={styles.trustItem}>
            <Ionicons name="refresh-outline" size={18} color={colors.accentInk} />
            <Text style={styles.trustText}>Free cancel 24h+</Text>
          </View>
          <View style={styles.trustItem}>
            <Ionicons name="pricetag-outline" size={18} color={colors.accentInk} />
            <Text style={styles.trustText}>Use DOORWAY100</Text>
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
  extraSection: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  quickRow: { gap: spacing.sm },
  quickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  quickPillText: { fontSize: 13, fontWeight: '600', color: colors.text },
  chainRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  chainIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chainBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chainTag: {
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chainTagText: { fontSize: 11, fontWeight: '700', color: colors.accentInk },
  trustGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 4,
  },
  trustItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.soft,
  },
  trustText: { fontSize: 11, fontWeight: '600', color: colors.textSecondary, textAlign: 'center' },
  pressed: { opacity: 0.72 },
});
