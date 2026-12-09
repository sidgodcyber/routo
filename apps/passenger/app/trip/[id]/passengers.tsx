import Ionicons from '@expo/vector-icons/Ionicons';
import { fetchSeatMap, holdSeats, useAction, useSession } from '@routo/mobile';
import {
  type Gender,
  type PassengerErrors,
  type PassengerInput,
  canChoose,
  formatDayLabel,
  formatINR,
  nextToDriver,
  parsePassengers,
  passengerInputs,
} from '@routo/shared';
import {
  AppText,
  ErrorBanner,
  LoadingScreen,
  MessageScreen,
  SwitchRow,
  colors,
  radius,
  spacing,
} from '@routo/ui';
import { Stack as RouterStack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScreenHeader } from '../../../components/screen-header.tsx';
import { useDemo } from '../../../lib/demo.tsx';
import { DEMO_DAY, demoSeatsForTrip, demoTripView } from '../../../lib/demo-data.ts';
import { useLoad } from '../../../lib/use-load.ts';

const SAVED_PASSENGERS: { name: string; age: string; gender: Gender }[] = [
  { name: 'Harshit Singh', age: '24', gender: 'male' },
  { name: 'Riya Sharma', age: '22', gender: 'female' },
  { name: 'Aman Verma', age: '25', gender: 'male' },
  { name: 'Dheeraj Rawat', age: '21', gender: 'male' },
];

/** AbhiBus-inspired Passenger Details screen matching Image 2. */
export default function Passengers() {
  const router = useRouter();
  const { client, account } = useSession();
  const { demoActive, account: demoAccount, addDemoBooking } = useDemo();
  const params = useLocalSearchParams<{ id: string; pickup: string; drop: string; seats: string }>();
  const seatIds = params.seats.split(',');
  const map = useLoad((c) => fetchSeatMap(c, params.id), [params.id], { enabled: !demoActive });
  const { busy, error, run } = useAction();
  const holder = demoActive ? demoAccount : account;

  const [inputs, setInputs] = useState<PassengerInput[]>([]);
  const [ages, setAges] = useState<Record<number, string>>({ 0: '24', 1: '22' });
  const [errors, setErrors] = useState<PassengerErrors[]>([]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [assured, setAssured] = useState(true);
  const [editingContact, setEditingContact] = useState(false);
  const [contactPhone, setContactPhone] = useState(holder?.phone?.replace(/^91/, '') || '9876543210');
  const [contactEmail, setContactEmail] = useState('harshit.singh@doorway.in');

  const seatSource = demoActive ? demoSeatsForTrip(params.id) : map.data;
  const seats = (seatSource ?? []).filter((s) => seatIds.includes(s.seat_id)).sort((a, b) => a.seat_no - b.seat_no);
  const demoTrip = demoActive ? demoTripView(params.id, DEMO_DAY) : null;

  useEffect(() => {
    if (inputs.length === 0 && seats.length > 0) {
      setInputs(passengerInputs(seats, { full_name: holder?.full_name ?? 'Harshit Singh', gender: holder?.gender ?? 'male' }));
    }
  }, [seats, inputs.length, holder]);

  if (!demoActive && map.data === null) {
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
    setInputs((all) =>
      all.map((p, j) =>
        j === i ? { ...p, ...change, ...(change.gender !== undefined && change.gender !== 'female' && { womenOnlyNeighbours: false }) } : p,
      ),
    );

  const subtotalPaise = seats.reduce((sum, s) => sum + s.price_paise, 0);
  const assuredPaise = assured ? 2900 : 0;
  const totalPaise = subtotalPaise + assuredPaise;

  function proceed() {
    const parsed = parsePassengers(inputs, seats);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors([]);
    if (demoActive) {
      const bookingId = addDemoBooking({
        tripId: params.id,
        date: DEMO_DAY,
        status: 'pending_payment',
        seats: parsed.passengers.map((p) => {
          const seat = seats.find((s) => s.seat_id === p.seat_id)!;
          return {
            seatId: p.seat_id,
            seatCode: seat.seat_code,
            passengerName: p.name,
            gender: p.gender,
            womenOnlyNeighbours: p.women_only_adjacent,
            pricePaise: seat.price_paise,
          };
        }),
      });
      router.replace({
        pathname: '/pay/[id]',
        params: { id: bookingId, assured: assured ? '1' : '0' },
      });
      return;
    }
    void run(async () => {
      const bookingId = await holdSeats(client, {
        tripId: params.id,
        pickupStopId: params.pickup,
        dropStopId: params.drop,
        passengers: parsed.passengers,
      });
      router.replace({
        pathname: '/pay/[id]',
        params: { id: bookingId, assured: assured ? '1' : '0' },
      });
    });
  }

  const taken = error !== null && error.includes('taken');

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <RouterStack.Screen options={{ headerShown: false }} />
      <ScreenHeader title="Passenger Details" />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {/* Top Assurance Trip Banner Card (matching Image 2) */}
        <View style={styles.assuranceFrame}>
          <View style={styles.assuranceHeader}>
            <Ionicons name="shield-checkmark" size={14} color="#FFFFFF" />
            <Text style={styles.assuranceHeaderText}>Top rated · Superior · Reliable</Text>
          </View>
          <View style={styles.assuranceBody}>
            <View style={styles.assuranceTopRow}>
              <Text style={styles.travellerMeta}>
                {seats.length} {seats.length === 1 ? 'Traveller' : 'Travellers'} · {formatDayLabel(DEMO_DAY)}
              </Text>
              <Pressable
                onPress={() =>
                  Alert.alert(
                    'Trip summary',
                    `${demoTrip?.listing.vehicle_make ?? 'Toyota'} ${demoTrip?.listing.vehicle_model ?? 'Innova Crysta'}\nSeats: ${seats.map((s) => s.seat_code).join(', ')}`,
                  )
                }
                style={styles.detailsLink}
              >
                <Text style={styles.detailsLinkText}>Details</Text>
                <Ionicons name="chevron-forward" size={14} color="#D94F43" />
              </Pressable>
            </View>

            <View style={styles.routeLine}>
              <Text style={styles.routeCity}>Haldwani</Text>
              <Ionicons name="arrow-forward" size={15} color="#14201C" />
              <Text style={styles.routeCity}>Delhi</Text>
            </View>
            <Text style={styles.vehicleLine}>
              {demoTrip ? `${demoTrip.listing.vehicle_make} ${demoTrip.listing.vehicle_model} · AC` : 'Verified Commercial Cab · AC'}
            </Text>

            <View style={styles.badgeStrip}>
              <View style={styles.infoPill}>
                <Ionicons name="car-outline" size={12} color="#146C94" />
                <Text style={styles.infoPillText}>Verified Cab</Text>
              </View>
              <View style={styles.infoPill}>
                <Ionicons name="checkmark-circle-outline" size={12} color="#146C94" />
                <Text style={styles.infoPillText}>Safety Checked</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Contact Details Card */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.cardTitle}>Contact Details</Text>
              <Text style={styles.cardSub}>Your Ticket and Trip Info will be sent here.</Text>
            </View>
            <Pressable onPress={() => setEditingContact((v) => !v)} hitSlop={10} accessibilityLabel="Edit contact details">
              <Ionicons name={editingContact ? 'checkmark-circle' : 'create-outline'} size={20} color="#14201C" />
            </Pressable>
          </View>

          {editingContact ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={contactPhone}
                onChangeText={setContactPhone}
                keyboardType="phone-pad"
                placeholder="Mobile number"
                style={styles.inlineInput}
              />
              <TextInput
                value={contactEmail}
                onChangeText={setContactEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="Email address"
                style={styles.inlineInput}
              />
            </View>
          ) : (
            <View style={styles.contactRow}>
              <View style={styles.contactChip}>
                <Ionicons name="call-outline" size={14} color="#64746E" />
                <Text style={styles.contactText}>{contactPhone}</Text>
              </View>
              <View style={[styles.contactChip, { flex: 1 }]}>
                <Ionicons name="mail-outline" size={14} color="#64746E" />
                <Text style={styles.contactText} numberOfLines={1}>
                  {contactEmail}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Select Passengers Card (Saved list pills + inline Name / Age / Gender icons) */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View>
              <Text style={styles.cardTitle}>Select Passengers</Text>
              <Text style={styles.cardSub}>
                {inputs.filter((p) => p.name.trim().length > 1).length}/{seats.length} Selected
              </Text>
            </View>
            <Pressable onPress={() => setActiveSlot((s) => (s + 1) % Math.max(1, seats.length))}>
              <Text style={styles.savedLink}>Saved List ›</Text>
            </Pressable>
          </View>

          {/* Horizontal Saved Passenger Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.savedRow}>
            {SAVED_PASSENGERS.map((sp) => {
              const isUsed = inputs[activeSlot]?.name === sp.name;
              return (
                <Pressable
                  key={sp.name}
                  onPress={() => {
                    update(activeSlot, { name: sp.name, gender: sp.gender });
                    setAges((prev) => ({ ...prev, [activeSlot]: sp.age }));
                  }}
                  style={[styles.savedPill, isUsed && styles.savedPillActive]}
                >
                  <View style={styles.savedPillTop}>
                    {isUsed && <Ionicons name="checkmark-circle" size={14} color="#0B4D3F" />}
                    <Text style={[styles.savedName, isUsed && { color: '#0B4D3F' }]} numberOfLines={1}>
                      {sp.name}
                    </Text>
                  </View>
                  <Text style={styles.savedMeta}>
                    {sp.age}y · {sp.gender === 'female' ? 'F' : 'M'}
                    {isUsed && seats[activeSlot] ? ` · ${seats[activeSlot]!.seat_code}` : ''}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Per-seat inline editor rows */}
          {inputs.map((p, i) => {
            const seat = seats[i]!;
            const e = errors[i] ?? {};
            return (
              <View key={p.seatId} style={styles.paxBlock}>
                <View style={styles.paxTagRow}>
                  <View style={styles.verifiedSeatTag}>
                    <Ionicons name="checkmark-circle" size={13} color="#1AB68B" />
                    <Text style={styles.verifiedSeatText}>
                      Seat {seat.seat_code}
                      {nextToDriver(seat) ? ' · Front seat' : ''}
                      {seat.women_only ? ' · Women only' : ''} · {formatINR(seat.price_paise)}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      setActiveSlot(i);
                      update(i, { name: '' });
                    }}
                  >
                    <Text style={styles.clearLink}>Clear</Text>
                  </Pressable>
                </View>

                <View style={styles.inlineEditorRow}>
                  <TextInput
                    value={p.name}
                    onFocus={() => setActiveSlot(i)}
                    onChangeText={(name) => update(i, { name })}
                    placeholder={i === 0 ? 'Passenger name' : `Passenger ${i + 1} name`}
                    autoCapitalize="words"
                    placeholderTextColor="#95A19C"
                    style={[styles.nameInput, e.name !== undefined && styles.inputErr]}
                  />
                  <TextInput
                    value={ages[i] ?? '24'}
                    onChangeText={(val) => setAges((prev) => ({ ...prev, [i]: val.replace(/\D/g, '').slice(0, 2) }))}
                    keyboardType="number-pad"
                    placeholder="Age"
                    placeholderTextColor="#95A19C"
                    style={styles.ageInput}
                  />
                  <View style={styles.genderToggle}>
                    <Pressable
                      onPress={() => update(i, { gender: 'male' })}
                      style={[styles.genderBtn, p.gender === 'male' && styles.genderBtnMale]}
                      accessibilityLabel="Male"
                    >
                      <Ionicons name="man-outline" size={18} color={p.gender === 'male' ? '#146C94' : '#64746E'} />
                    </Pressable>
                    <Pressable
                      onPress={() => update(i, { gender: 'female' })}
                      style={[styles.genderBtn, p.gender === 'female' && styles.genderBtnFemale]}
                      accessibilityLabel="Female"
                    >
                      <Ionicons name="woman-outline" size={18} color={p.gender === 'female' ? '#B4306A' : '#64746E'} />
                    </Pressable>
                  </View>
                </View>

                {e.name !== undefined && <Text style={styles.errText}>{e.name}</Text>}
                {e.gender !== undefined && <Text style={styles.errText}>{e.gender}</Text>}

                {p.gender === 'female' && (
                  <SwitchRow
                    label="Women passengers only next to me"
                    hint="Seats beside this one are kept for women."
                    value={p.womenOnlyNeighbours}
                    onValueChange={(womenOnlyNeighbours) => update(i, { womenOnlyNeighbours })}
                  />
                )}
              </View>
            );
          })}
        </View>

        {/* Doorway Assured Card (matching Abhi Assured in Image 2) */}
        <View style={styles.assuredCard}>
          <View style={styles.assuredBadge}>
            <Ionicons name="shield-checkmark" size={13} color="#FFFFFF" />
            <Text style={styles.assuredBadgeText}>Doorway Assured</Text>
          </View>
          <Text style={styles.assuredHeadline}>
            Secure your trip only at <Text style={{ fontWeight: '800' }}>₹29</Text>
          </Text>

          <View style={styles.assuredInner}>
            <View style={styles.assuredBenefit}>
              <View style={styles.benefitTag}>
                <Text style={styles.benefitTagNum}>1.5x</Text>
                <Text style={styles.benefitTagSub}>REFUND</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.benefitTitle}>Travel Guarantee or 1.5x Refund</Text>
                <Text style={styles.benefitSub}>if cancelled by driver</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.benefitMoney}>{formatINR(Math.round(subtotalPaise * 1.5))}</Text>
                <Text style={styles.benefitSub}>1.5x Refund</Text>
              </View>
            </View>

            <View style={styles.benefitDivider} />

            <View style={styles.assuredBenefit}>
              <View style={styles.benefitTag}>
                <Text style={styles.benefitTagNum}>100%</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.benefitTitle}>Money back Guarantee</Text>
                <Text style={styles.benefitSub}>for delays or quality issues</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.benefitMoney}>{formatINR(subtotalPaise)}</Text>
                <Text style={styles.benefitSub}>100% refund</Text>
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => setAssured((v) => !v)}
            style={[styles.assuredToggleBtn, assured && styles.assuredToggleActive]}
          >
            <Ionicons name={assured ? 'checkmark-circle' : 'add-circle-outline'} size={16} color={assured ? '#0B4D3F' : '#14201C'} />
            <Text style={[styles.assuredToggleText, assured && { color: '#0B4D3F' }]}>
              {assured ? 'Added to trip (+₹29) · Tap to remove' : 'Add Doorway Assured (+₹29)'}
            </Text>
          </Pressable>
        </View>

        <ErrorBanner message={error} />
      </ScrollView>

      {/* Bottom Sticky Bar matching Image 2 */}
      <View style={styles.bottomWrap}>
        <View style={styles.promoStrip}>
          <Ionicons name="sparkles" size={14} color="#0B4D3F" />
          <Text style={styles.promoStripText}>Apply DOORWAY100 on Payment to save ₹100</Text>
        </View>
        <View style={styles.bottomBar}>
          <View style={{ flex: 1, gap: 1 }}>
            <View style={styles.bottomPriceRow}>
              <Text style={styles.bottomPrice}>{formatINR(totalPaise)}</Text>
              <Text style={styles.bottomSeats}>
                {seats.length} {seats.length === 1 ? 'Seat' : 'Seats'}
              </Text>
            </View>
            <Text style={styles.bottomSub}>Incl. GST{assured ? ' · Doorway Assured' : ''}</Text>
          </View>

          {taken ? (
            <Pressable onPress={() => router.back()} style={styles.proceedBtn}>
              <Text style={styles.proceedText}>Re-select</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={proceed}
              disabled={busy}
              style={({ pressed }) => [styles.proceedBtn, (pressed || busy) && { opacity: 0.78 }]}
            >
              <Text style={styles.proceedText}>{busy ? 'Holding...' : 'Proceed'}</Text>
              <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
            </Pressable>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F7F6' },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 24, gap: 14 },
  assuranceFrame: {
    borderRadius: 18,
    backgroundColor: '#1B6B7C',
    padding: 2,
    shadowColor: '#0B2821',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  assuranceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  assuranceHeaderText: { fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
  assuranceBody: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    gap: 4,
  },
  assuranceTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  travellerMeta: { fontSize: 12, fontWeight: '500', color: '#64746E' },
  detailsLink: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  detailsLinkText: { fontSize: 12.5, fontWeight: '600', color: '#D94F43' },
  routeLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  routeCity: { fontSize: 16.5, fontWeight: '800', color: '#14201C' },
  vehicleLine: { fontSize: 12.5, color: '#64746E' },
  badgeStrip: { flexDirection: 'row', gap: 8, marginTop: 8 },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EDF6FA',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  infoPillText: { fontSize: 11.5, fontWeight: '600', color: '#146C94' },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E5ECE9',
  },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#14201C' },
  cardSub: { fontSize: 12.5, color: '#64746E' },
  contactRow: { flexDirection: 'row', gap: 10 },
  contactChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F6F8F7',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  contactText: { fontSize: 13, fontWeight: '600', color: '#14201C' },
  inlineInput: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#14201C',
  },
  savedLink: { fontSize: 13, fontWeight: '700', color: '#D94F43' },
  savedRow: { gap: 8 },
  savedPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#F3F5F4',
    borderWidth: 1,
    borderColor: '#E5EAE7',
    minWidth: 118,
    gap: 2,
  },
  savedPillActive: { backgroundColor: '#E6F7F2', borderColor: '#1AB68B' },
  savedPillTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  savedName: { fontSize: 13, fontWeight: '700', color: '#14201C', maxWidth: 100 },
  savedMeta: { fontSize: 11, color: '#64746E' },
  paxBlock: { gap: 8, paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E8EEEB' },
  paxTagRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  verifiedSeatTag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedSeatText: { fontSize: 12, fontWeight: '600', color: '#14201C' },
  clearLink: { fontSize: 12.5, fontWeight: '600', color: '#64746E' },
  inlineEditorRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  nameInput: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE3E0',
    backgroundColor: '#FBFDFC',
    paddingHorizontal: 12,
    fontSize: 14.5,
    fontWeight: '500',
    color: '#14201C',
  },
  ageInput: {
    width: 54,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE3E0',
    backgroundColor: '#FBFDFC',
    textAlign: 'center',
    fontSize: 14.5,
    fontWeight: '600',
    color: '#14201C',
  },
  inputErr: { borderColor: colors.danger },
  errText: { fontSize: 12, color: colors.danger },
  genderToggle: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE3E0',
    overflow: 'hidden',
    height: 46,
  },
  genderBtn: { width: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  genderBtnMale: { backgroundColor: '#E5F2FA' },
  genderBtnFemale: { backgroundColor: '#FCE8F1' },
  assuredCard: {
    backgroundColor: '#E8F3F8',
    borderRadius: 20,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#CEE4EF',
  },
  assuredBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 5,
    backgroundColor: '#0B4D3F',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  assuredBadgeText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  assuredHeadline: { fontSize: 15.5, fontWeight: '600', color: '#14201C', textAlign: 'center' },
  assuredInner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  assuredBenefit: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  benefitTag: {
    width: 44,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#EBF4FC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefitTagNum: { fontSize: 13, fontWeight: '800', color: '#146C94' },
  benefitTagSub: { fontSize: 8, fontWeight: '700', color: '#146C94' },
  benefitTitle: { fontSize: 13, fontWeight: '700', color: '#14201C' },
  benefitSub: { fontSize: 11.5, color: '#64746E' },
  benefitMoney: { fontSize: 13.5, fontWeight: '800', color: '#146C94' },
  benefitDivider: { height: StyleSheet.hairlineWidth, backgroundColor: '#E8EEEB' },
  assuredToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4E4EC',
  },
  assuredToggleActive: { backgroundColor: '#E6F7F2', borderColor: '#1AB68B' },
  assuredToggleText: { fontSize: 13, fontWeight: '700', color: '#14201C' },
  bottomWrap: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#DCE3E0',
  },
  promoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#E6F7F2',
    paddingVertical: 6,
  },
  promoStripText: { fontSize: 12, fontWeight: '700', color: '#0B4D3F' },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
    gap: 12,
  },
  bottomPriceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  bottomPrice: { fontSize: 20, fontWeight: '800', color: '#14201C' },
  bottomSeats: { fontSize: 13, fontWeight: '600', color: '#14201C' },
  bottomSub: { fontSize: 11.5, color: '#64746E' },
  proceedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0B4D3F',
    paddingHorizontal: 26,
    height: 48,
    borderRadius: 12,
  },
  proceedText: { fontSize: 15.5, fontWeight: '700', color: '#FFFFFF' },
});
