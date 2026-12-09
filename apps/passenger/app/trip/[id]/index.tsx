import Ionicons from '@expo/vector-icons/Ionicons';
import { fetchTripView } from '@routo/mobile';
import { type MapSeat, formatINR, indiaTime, indiaToday, stillChoosable, toggleSeat } from '@routo/shared';
import { AppText, Card, ErrorBanner, LoadingScreen, MessageScreen, SeatMap, colors, radius, spacing } from '@routo/ui';
import { Stack as RouterStack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScreenHeader } from '../../../components/screen-header.tsx';
import { useDemo } from '../../../lib/demo.tsx';
import { DEMO_RIDE_META, demoTripView } from '../../../lib/demo-data.ts';
import { useLoad } from '../../../lib/use-load.ts';

const CAR_TOP = require('../../../assets/car-top.jpg');

/** How often the seat map is read again while open, so seats others take turn grey. */
const SEAT_REFRESH_MS = 10_000;

/**
 * Select Seats: photorealistic top-down car seat map (Image 2 style) paired with
 * AbhiBus-style boarding/dropping point picker & vehicle amenities.
 */
export default function Trip() {
  const router = useRouter();
  const { demoActive } = useDemo();
  const params = useLocalSearchParams<{ id: string; pickup?: string; drop?: string; passengers?: string }>();
  const passengers = Math.max(1, Number(params.passengers ?? '1'));
  const view = useLoad((client) => fetchTripView(client, params.id), [params.id], {
    refreshMs: SEAT_REFRESH_MS,
    enabled: !demoActive,
  });
  const data = demoActive ? demoTripView(params.id, indiaToday()) : view.data;

  const [pickup, setPickup] = useState(params.pickup);
  const [drop, setDrop] = useState(params.drop);
  const [chosen, setChosen] = useState<string[]>(() => (demoActive ? [`${params.id}-1A`, `${params.id}-1B`] : []));
  const [problem, setProblem] = useState<string | null>(null);
  const [stopsModal, setStopsModal] = useState<'pickup' | 'drop' | null>(null);

  if (data === null) {
    return view.error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Could not load this trip" body={view.error} actionLabel="Try again" onAction={() => void view.reload()} />
    );
  }

  const { listing, stops, seats } = data;
  const pickups = stops.filter((s) => s.kind === 'pickup');
  const pickupStop = pickups.find((s) => s.id === pickup) ?? pickups[0];
  const drops = stops.filter((s) => s.kind === 'drop' && (pickupStop === undefined || s.scheduled_at > pickupStop.scheduled_at));
  const dropStop = drops.find((s) => s.id === drop) ?? drops[0];

  const picked = stillChoosable(chosen, seats);
  const total = picked.reduce((sum, s) => sum + s.price_paise, 0);
  const closed = !demoActive && (new Date(listing.booking_closes_at) <= new Date() || listing.status !== 'scheduled');
  const bookable = !listing.is_own_trip && !closed;
  const meta = DEMO_RIDE_META[listing.trip_id];

  function tap(seat: MapSeat) {
    const limit = demoActive ? 4 : passengers;
    const next = toggleSeat(picked.map((s) => s.seat_id), seat, limit);
    setChosen(next.chosen);
    setProblem(next.problem);
  }

  function next() {
    if (pickupStop === undefined || dropStop === undefined) {
      setProblem('Choose where you get on and off.');
      return;
    }
    if (demoActive) {
      if (picked.length === 0) {
        setProblem('Choose at least one seat.');
        return;
      }
    } else if (picked.length !== passengers) {
      setProblem(passengers === 1 ? 'Choose a seat.' : `Choose ${passengers} seats.`);
      return;
    }
    router.push({
      pathname: '/trip/[id]/passengers',
      params: { id: listing.trip_id, pickup: pickupStop.id, drop: dropStop.id, seats: picked.map((s) => s.seat_id).join(',') },
    });
  }

  const vehicleTitle = `${listing.vehicle_model}`;
  const vehicleSubtitle =
    meta?.seaterLabel ??
    [`${listing.vehicle_make}`, listing.vehicle_color, listing.has_ac ? 'AC' : 'Non-AC', 'Luggage Space'].filter(Boolean).join(' · ');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <RouterStack.Screen options={{ headerShown: false }} />
      <ScreenHeader title="Select Seats" />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Vehicle header matching Image 2 */}
        <View style={styles.headerBlock}>
          <Text style={styles.vehicleTitle}>{vehicleTitle}</Text>
          <Text style={styles.vehicleSub}>{vehicleSubtitle}</Text>
        </View>

        {/* AbhiBus-style compact Boarding & Dropping strip */}
        {bookable && (
          <View style={styles.stopStrip}>
            <Pressable
              onPress={() => setStopsModal('pickup')}
              style={({ pressed }) => [styles.stopPill, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Change boarding point"
            >
              <View style={styles.dotGreen} />
              <View style={styles.stopCopy}>
                <Text style={styles.stopLabel}>Boarding · {pickupStop ? indiaTime(new Date(pickupStop.scheduled_at)) : '--'}</Text>
                <Text style={styles.stopPlace} numberOfLines={1}>
                  {pickupStop?.hubName ?? 'Select hub'}
                </Text>
              </View>
              <Ionicons name="chevron-down" size={14} color="#64746E" />
            </Pressable>

            <View style={styles.stopSep} />

            <Pressable
              onPress={() => setStopsModal('drop')}
              style={({ pressed }) => [styles.stopPill, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Change dropping point"
            >
              <View style={styles.dotRed} />
              <View style={styles.stopCopy}>
                <Text style={styles.stopLabel}>Dropping · {dropStop ? indiaTime(new Date(dropStop.scheduled_at)) : '--'}</Text>
                <Text style={styles.stopPlace} numberOfLines={1}>
                  {dropStop?.hubName ?? 'Select hub'}
                </Text>
              </View>
              <Ionicons name="chevron-down" size={14} color="#64746E" />
            </Pressable>
          </View>
        )}

        {listing.is_own_trip ? (
          <>
            <Card>
              <AppText variant="label">Your trip</AppText>
              <AppText tone="secondary">You can&apos;t book seats on your own trip.</AppText>
            </Card>
            <SeatMap seats={seats} chosen={[]} onTapSeat={() => {}} formatPrice={formatINR} readOnly carImage={CAR_TOP} />
          </>
        ) : closed ? (
          <Card>
            <AppText>Bookings for this trip have closed.</AppText>
          </Card>
        ) : (
          <>
            <SeatMap seats={seats} chosen={picked.map((s) => s.seat_id)} onTapSeat={tap} formatPrice={formatINR} carImage={CAR_TOP} />

            {/* AbhiBus-style trip perks & policy strip */}
            <View style={styles.perksRow}>
              <View style={styles.perkChip}>
                <Ionicons name="snow-outline" size={13} color="#0B4D3F" />
                <Text style={styles.perkText}>{listing.has_ac ? 'AC Cabin' : 'Non-AC'}</Text>
              </View>
              <View style={styles.perkChip}>
                <Ionicons name="navigate-outline" size={13} color="#0B4D3F" />
                <Text style={styles.perkText}>Live GPS</Text>
              </View>
              <View style={styles.perkChip}>
                <Ionicons name="shield-checkmark-outline" size={13} color="#0B4D3F" />
                <Text style={styles.perkText}>Free cancel 24h+</Text>
              </View>
            </View>

            {seats.some((s) => s.women_only && s.state === 'available') && (
              <Text style={styles.womenNotice}>
                Seats marked with the woman symbol are next to a woman who asked for women-only neighbours.
              </Text>
            )}

            <ErrorBanner message={problem ?? (!demoActive ? view.error : null)} />
          </>
        )}
      </ScrollView>

      {/* Bottom Sticky Confirm Bar matching Image 2 */}
      {bookable && (
        <View style={styles.bottomBar}>
          {picked.length > 0 && (
            <View style={styles.fareBarRow}>
              <Text style={styles.fareSeatsText}>
                Seats: {picked.map((s) => s.seat_code).join(', ')}
              </Text>
              <Text style={styles.fareAmountText}>
                {formatINR(total)} <Text style={styles.fareGstText}>incl. GST</Text>
              </Text>
            </View>
          )}
          <Pressable
            onPress={next}
            disabled={picked.length === 0}
            accessibilityRole="button"
            accessibilityState={{ disabled: picked.length === 0 }}
            style={({ pressed }) => [
              styles.confirmBtn,
              picked.length === 0 && styles.confirmBtnDisabled,
              pressed && picked.length > 0 && styles.confirmBtnPressed,
            ]}
          >
            <Text style={styles.confirmBtnText}>
              {picked.length > 0 ? `Confirm Seats (${picked.length})` : 'Select Seats to Continue'}
            </Text>
            {picked.length > 0 && <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />}
          </Pressable>
        </View>
      )}

      {/* AbhiBus-style Boarding / Dropping Point Modal */}
      <Modal visible={stopsModal !== null} transparent animationType="slide" onRequestClose={() => setStopsModal(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setStopsModal(null)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {stopsModal === 'pickup' ? 'Select Boarding Point' : 'Select Dropping Point'}
              </Text>
              <Pressable onPress={() => setStopsModal(null)} hitSlop={10}>
                <Ionicons name="close" size={22} color="#14201C" />
              </Pressable>
            </View>
            <View style={{ gap: 10 }}>
              {(stopsModal === 'pickup' ? pickups : drops).map((stop) => {
                const selected = stopsModal === 'pickup' ? stop.id === pickupStop?.id : stop.id === dropStop?.id;
                return (
                  <Pressable
                    key={stop.id}
                    onPress={() => {
                      if (stopsModal === 'pickup') setPickup(stop.id);
                      else setDrop(stop.id);
                      setProblem(null);
                      setStopsModal(null);
                    }}
                    style={[styles.stopOption, selected && styles.stopOptionSelected]}
                  >
                    <View style={styles.stopTimeBadge}>
                      <Text style={[styles.stopTimeText, selected && { color: '#0B4D3F' }]}>
                        {indiaTime(new Date(stop.scheduled_at))}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.stopOptionTitle}>{stop.hubName}</Text>
                      {stop.landmark && <Text style={styles.stopOptionSub}>{stop.landmark}</Text>}
                    </View>
                    {selected && <Ionicons name="checkmark-circle" size={20} color="#0B4D3F" />}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.card },
  scrollContent: { paddingHorizontal: 18, paddingBottom: 20, gap: 12 },
  headerBlock: { paddingTop: 4, gap: 2 },
  vehicleTitle: { fontSize: 21, fontWeight: '800', color: '#14201C' },
  vehicleSub: { fontSize: 13, color: '#64746E' },
  stopStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F6F8F7',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4EAE7',
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  stopPill: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dotGreen: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#1AB68B' },
  dotRed: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#D94F43' },
  stopCopy: { flex: 1, gap: 1 },
  stopLabel: { fontSize: 10.5, fontWeight: '600', color: '#64746E' },
  stopPlace: { fontSize: 12.5, fontWeight: '700', color: '#14201C' },
  stopSep: { width: 1, height: 28, backgroundColor: '#DCE3E0', marginHorizontal: 8 },
  perksRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  perkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E6F7F2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  perkText: { fontSize: 11.5, fontWeight: '600', color: '#0B4D3F' },
  womenNotice: { fontSize: 12.5, color: '#B4306A', lineHeight: 17, textAlign: 'center' },
  bottomBar: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E4EAE7',
    gap: 8,
  },
  fareBarRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  fareSeatsText: { fontSize: 13, fontWeight: '600', color: '#64746E' },
  fareAmountText: { fontSize: 16, fontWeight: '800', color: '#14201C' },
  fareGstText: { fontSize: 11, fontWeight: '500', color: '#64746E' },
  confirmBtn: {
    height: 52,
    borderRadius: 14,
    backgroundColor: '#0B4D3F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  confirmBtnPressed: { backgroundColor: '#083A30' },
  confirmBtnDisabled: { opacity: 0.45 },
  confirmBtnText: { fontSize: 15.5, fontWeight: '700', color: '#FFFFFF' },
  pressed: { opacity: 0.7 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(10, 20, 17, 0.45)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 14,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 17, fontWeight: '700', color: '#14201C' },
  stopOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4EAE7',
    backgroundColor: '#F9FBFA',
  },
  stopOptionSelected: { backgroundColor: '#E6F7F2', borderColor: '#1AB68B' },
  stopTimeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E4EAE7',
  },
  stopTimeText: { fontSize: 13, fontWeight: '700', color: '#14201C' },
  stopOptionTitle: { fontSize: 14.5, fontWeight: '700', color: '#14201C' },
  stopOptionSub: { fontSize: 12, color: '#64746E' },
});
