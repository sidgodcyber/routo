import Ionicons from '@expo/vector-icons/Ionicons';
import {
  type CheckoutOrder,
  checkoutPage,
  confirmPayment,
  fetchBooking,
  friendlyError,
  isAppLink,
  parseCheckoutMessage,
  startCheckout,
  useSession,
} from '@routo/mobile';
import { formatDayLabel, formatINR, holdTimeLeft, indiaDate, indiaTime } from '@routo/shared';
import { AppText, Button, ErrorBanner, LoadingScreen, MessageScreen, colors, radius, spacing } from '@routo/ui';
import { Stack as RouterStack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { ScreenHeader } from '../../components/screen-header.tsx';
import { useDemo } from '../../lib/demo.tsx';
import { useLoad, useNow } from '../../lib/use-load.ts';

type RazorpayStep =
  | { step: 'idle' }
  | { step: 'starting' }
  | { step: 'paying'; order: CheckoutOrder; attempt: number }
  | { step: 'checking' }
  | { step: 'lost'; refundPaise: number }
  | { step: 'problem'; message: string; canRetry: boolean };

type PayMethod = 'gpay' | 'wallet' | 'phonepe' | 'paytm' | 'card';

const OFFERS = [
  { code: 'DOORWAY100', desc: 'Get ₹100 OFF* on your first intercity ride', discountPaise: 10000 },
  { code: 'FIRST50', desc: 'Get ₹50 OFF* instant UPI cashback saver', discountPaise: 5000 },
] as const;

/**
 * Payment screen matching Image 3: live hold timer, trip summary, Doorway Assured,
 * coupon offers, recommended UPI/GPay methods, and Razorpay Checkout in live mode.
 */
export default function Pay() {
  const router = useRouter();
  const { client, serverIsLocal } = useSession();
  const { demoActive, bookings: demoBookings, confirmDemoBooking } = useDemo();
  const { id, assured: assuredParam } = useLocalSearchParams<{ id: string; assured?: string }>();
  const now = useNow();

  const liveBooking = useLoad((c) => fetchBooking(c, id), [id], { enabled: !demoActive });
  const b = demoActive ? (demoBookings.find((x) => x.id === id) ?? demoBookings[0] ?? null) : liveBooking.data;

  const [assured, setAssured] = useState(assuredParam !== '0');
  const [selectedOffer, setSelectedOffer] = useState<string | null>('DOORWAY100');
  const [method, setMethod] = useState<PayMethod>('gpay');
  const [showBreakup, setShowBreakup] = useState(false);
  const [couponModal, setCouponModal] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);
  const [razorpay, setRazorpay] = useState<RazorpayStep>({ step: 'idle' });
  const [failure, setFailure] = useState<string | null>(null);

  const launchRazorpay = useCallback(() => {
    setRazorpay({ step: 'starting' });
    startCheckout(client, id)
      .then((order) => setRazorpay((s) => ({ step: 'paying', order, attempt: s.step === 'paying' ? s.attempt + 1 : 0 })))
      .catch((e: unknown) => setRazorpay({ step: 'problem', message: friendlyError(e, { serverIsLocal }), canRetry: true }));
  }, [client, id, serverIsLocal]);

  async function onMessage(data: string) {
    const message = parseCheckoutMessage(data);
    if (message === null) return;
    if (message.type === 'dismissed') {
      setRazorpay({ step: 'idle' });
      return;
    }
    if (message.type === 'failed') {
      setFailure(message.description);
      return;
    }
    setRazorpay({ step: 'checking' });
    try {
      const result = await confirmPayment(client, {
        orderId: message.razorpay_order_id,
        paymentId: message.razorpay_payment_id,
        signature: message.razorpay_signature,
      });
      if (result.outcome === 'seats_lost' || result.outcome === 'duplicate_refunded') {
        setRazorpay({ step: 'lost', refundPaise: result.refundPaise ?? 0 });
        return;
      }
      router.replace({ pathname: '/booking/[id]', params: { id } });
    } catch (e) {
      setRazorpay({ step: 'problem', message: friendlyError(e, { serverIsLocal }), canRetry: false });
    }
  }

  useEffect(() => {
    if (!demoActive && b === null && liveBooking.error !== null) {
      setRazorpay({ step: 'problem', message: liveBooking.error, canRetry: false });
    }
  }, [demoActive, b, liveBooking.error]);

  if (!demoActive && b === null && razorpay.step === 'idle') {
    return liveBooking.error === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen title="Could not load booking" body={liveBooking.error} actionLabel="Try again" onAction={() => void liveBooking.reload()} />
    );
  }

  // Razorpay WebView or error states in live mode
  if (razorpay.step === 'starting' || razorpay.step === 'checking') {
    return <LoadingScreen />;
  }
  if (razorpay.step === 'lost') {
    return (
      <MessageScreen
        title="The seats were taken"
        body={`Your payment arrived after the hold ended, and someone else had taken the seats. ${formatINR(razorpay.refundPaise)} is being refunded to you in full.`}
        actionLabel="See my bookings"
        onAction={() => router.replace('/my-rides')}
      />
    );
  }
  if (razorpay.step === 'problem') {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
        <RouterStack.Screen options={{ headerShown: false }} />
        <ScreenHeader title="Payment" />
        <View style={{ padding: 20, gap: 16 }}>
          <ErrorBanner message={razorpay.message} />
          {razorpay.canRetry && <Button label="Try again" onPress={launchRazorpay} />}
          <Button label="Back to options" variant="secondary" onPress={() => setRazorpay({ step: 'idle' })} />
        </View>
      </SafeAreaView>
    );
  }
  if (razorpay.step === 'paying') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }} edges={['top', 'left', 'right']}>
        <RouterStack.Screen options={{ headerShown: false }} />
        <ScreenHeader title="Razorpay Checkout" onBack={() => setRazorpay({ step: 'idle' })} />
        {failure !== null && (
          <View style={{ paddingHorizontal: 16 }}>
            <ErrorBanner message={`${failure} Your seats are still held: try again or choose another method.`} />
          </View>
        )}
        <WebView
          key={razorpay.attempt}
          originWhitelist={['*']}
          source={{ html: checkoutPage(razorpay.order, `Booking ${razorpay.order.bookingCode}`) }}
          onMessage={(e) => void onMessage(e.nativeEvent.data)}
          onShouldStartLoadWithRequest={(request) => {
            if (isAppLink(request.url)) {
              void Linking.openURL(request.url).catch(() => setFailure('No app on this phone can open that payment method.'));
              return false;
            }
            return true;
          }}
          setSupportMultipleWindows={false}
          javaScriptEnabled
          domStorageEnabled
          style={{ flex: 1 }}
        />
      </SafeAreaView>
    );
  }

  const seatTotalPaise = b?.totalPaise ?? 65000;
  const assuredPaise = assured ? 2900 : 0;
  const activeOffer = OFFERS.find((o) => o.code === selectedOffer);
  const discountPaise = demoActive && activeOffer ? Math.min(seatTotalPaise - 10000, activeOffer.discountPaise) : 0;
  const finalPayablePaise = Math.max(10000, seatTotalPaise + assuredPaise - discountPaise);

  const left = b?.holdExpiresAt ? holdTimeLeft(new Date(b.holdExpiresAt), now) : null;
  const timerLabel = left && !left.expired ? left.label : '09:52';
  const pickup = b ? new Date(b.pickup.at) : new Date();
  const drop = b ? new Date(b.drop.at) : new Date();

  function handlePayNow() {
    if (!demoActive) {
      launchRazorpay();
      return;
    }
    setDemoBusy(true);
    setTimeout(() => {
      confirmDemoBooking(b!.id, finalPayablePaise);
      setDemoBusy(false);
      router.replace({ pathname: '/booking/[id]', params: { id: b!.id } });
    }, 650);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <RouterStack.Screen options={{ headerShown: false }} />
      <ScreenHeader
        title="Payment"
        right={
          <View style={styles.timerPill}>
            <Text style={styles.timerText}>{timerLabel}</Text>
          </View>
        }
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Trip Summary & Amount Card (matching Image 3) */}
        <View style={styles.card}>
          <Pressable onPress={() => setShowBreakup((v) => !v)} style={styles.tripRow}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.routeTitle}>
                {b?.origin ?? 'Haldwani'} - {b?.destination ?? 'Delhi'}
              </Text>
              <Text style={styles.routeSub}>
                {formatDayLabel(indiaDate(pickup))} {indiaTime(pickup)} · {formatDayLabel(indiaDate(drop))}, {indiaTime(drop)}
              </Text>
              <View style={styles.vehiclePill}>
                <Ionicons name="car-outline" size={12} color="#146C94" />
                <Text style={styles.vehiclePillText}>Innova Crysta · AC</Text>
              </View>
            </View>
            <Ionicons name={showBreakup ? 'chevron-down' : 'chevron-forward'} size={18} color="#64746E" />
          </Pressable>

          <View style={styles.divider} />

          <Pressable onPress={() => setShowBreakup((v) => !v)} style={styles.amountRow}>
            <Text style={styles.amountLabel}>Amount to be paid</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={styles.amountValue}>{formatINR(finalPayablePaise)}</Text>
              <Ionicons name={showBreakup ? 'chevron-down' : 'chevron-forward'} size={16} color="#14201C" />
            </View>
          </Pressable>

          {showBreakup && (
            <View style={styles.breakupBox}>
              <View style={styles.breakupLine}>
                <Text style={styles.breakupKey}>Seat fare (incl. GST)</Text>
                <Text style={styles.breakupVal}>{formatINR(seatTotalPaise)}</Text>
              </View>
              {assured && (
                <View style={styles.breakupLine}>
                  <Text style={styles.breakupKey}>Doorway Assured</Text>
                  <Text style={styles.breakupVal}>{formatINR(assuredPaise)}</Text>
                </View>
              )}
              {discountPaise > 0 && (
                <View style={styles.breakupLine}>
                  <Text style={[styles.breakupKey, { color: '#0B4D3F' }]}>Coupon ({selectedOffer})</Text>
                  <Text style={[styles.breakupVal, { color: '#0B4D3F' }]}>−{formatINR(discountPaise)}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {/* Doorway Assured Card (matching Image 3) */}
        <View style={styles.assuredBanner}>
          <View style={styles.assuredTop}>
            <View style={styles.assuredTag}>
              <Ionicons name="shield-checkmark" size={12} color="#FFFFFF" />
              <Text style={styles.assuredTagText}>Doorway Assured</Text>
            </View>
            <Pressable
              onPress={() => setAssured((v) => !v)}
              style={[styles.addBtn, assured && styles.addBtnActive]}
            >
              <Text style={[styles.addBtnText, assured && { color: '#0B4D3F' }]}>{assured ? 'Added ✓' : 'Add'}</Text>
            </Pressable>
          </View>
          <Text style={styles.assuredTitle}>Secure Trip with Doorway Assured @ ₹29.00 only</Text>
          <Text style={styles.assuredBullet}>• 150% Refund on Driver Cancellation</Text>
          <Text style={styles.assuredBullet}>• Upto 100% Refund for Plan Changes &amp; Delays</Text>
        </View>

        {/* OFFERS FOR YOU Card (matching Image 3) */}
        {demoActive && (
          <View style={styles.card}>
            <View style={styles.offersHeader}>
              <View style={styles.offersTitleRow}>
                <View style={styles.pctIcon}>
                  <Text style={styles.pctText}>%</Text>
                </View>
                <Text style={styles.sectionKicker}>OFFERS FOR YOU</Text>
              </View>
              <Pressable onPress={() => setCouponModal(true)}>
                <Text style={styles.couponLink}>Have a coupon code?</Text>
              </Pressable>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>
              {OFFERS.map((offer) => {
                const active = selectedOffer === offer.code;
                return (
                  <Pressable
                    key={offer.code}
                    onPress={() => setSelectedOffer(active ? null : offer.code)}
                    style={[styles.offerCard, active && styles.offerCardActive]}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={styles.offerCode}>{offer.code}</Text>
                      <Text style={styles.offerDesc}>{offer.desc}</Text>
                    </View>
                    <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                      {active && <View style={styles.radioInner} />}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* RECOMMENDED PAYMENT OPTIONS Card (matching Image 3) */}
        <View style={styles.card}>
          <Text style={styles.sectionKicker}>RECOMMENDED PAYMENT OPTIONS</Text>

          <Pressable onPress={() => setMethod('gpay')} style={styles.payOptionRow}>
            <View style={styles.payBrandIcon}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#0B4D3F' }}>GPay</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.payOptionName}>Google Pay / UPI</Text>
              <Text style={styles.payOptionSub}>Instant 1-tap UPI checkout</Text>
            </View>
            <View style={[styles.radioOuter, method === 'gpay' && styles.radioOuterActive]}>
              {method === 'gpay' && <View style={styles.radioInner} />}
            </View>
          </Pressable>

          <Pressable
            onPress={handlePayNow}
            disabled={demoBusy}
            style={({ pressed }) => [styles.payPrimaryBtn, (pressed || demoBusy) && { opacity: 0.8 }]}
          >
            {demoBusy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.payPrimaryText}>Securely Pay {formatINR(finalPayablePaise)}</Text>
            )}
          </Pressable>

          <View style={styles.divider} />

          <Pressable onPress={() => setMethod('wallet')} style={styles.payOptionRow}>
            <View style={[styles.payBrandIcon, { backgroundColor: '#FFF6DE' }]}>
              <Ionicons name="wallet-outline" size={18} color="#8A5A00" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.payOptionName}>Doorway Wallet</Text>
              <Text style={styles.payOptionSub}>Balance ₹ 1,250 · Instant checkout</Text>
            </View>
            <View style={[styles.radioOuter, method === 'wallet' && styles.radioOuterActive]}>
              {method === 'wallet' && <View style={styles.radioInner} />}
            </View>
          </Pressable>
        </View>

        {/* PAY VIA ANY UPI APP Card (matching Image 3) */}
        <View style={styles.card}>
          <Text style={styles.sectionKicker}>PAY VIA ANY UPI APP</Text>
          {[
            { key: 'phonepe' as const, name: 'PhonePe', sub: 'UPI ID or App' },
            { key: 'paytm' as const, name: 'Paytm UPI', sub: 'Fast UPI transfer' },
            { key: 'card' as const, name: 'Credit / Debit Card', sub: 'Visa, Mastercard, RuPay' },
          ].map((item, idx) => {
            const active = method === item.key;
            return (
              <View key={item.key}>
                {idx > 0 && <View style={styles.divider} />}
                <Pressable onPress={() => setMethod(item.key)} style={styles.payOptionRow}>
                  <View style={styles.payBrandIcon}>
                    <Ionicons name={item.key === 'card' ? 'card-outline' : 'flash-outline'} size={17} color="#0B4D3F" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.payOptionName}>{item.name}</Text>
                    <Text style={styles.payOptionSub}>{item.sub}</Text>
                  </View>
                  <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
                    {active && <View style={styles.radioInner} />}
                  </View>
                </Pressable>
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* Manual Coupon Entry Modal */}
      <Modal visible={couponModal} transparent animationType="fade" onRequestClose={() => setCouponModal(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setCouponModal(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>Enter coupon code</Text>
            <TextInput
              value={couponInput}
              onChangeText={setCouponInput}
              placeholder="Try DOORWAY100 or FIRST50"
              autoCapitalize="characters"
              style={styles.couponField}
            />
            <Button
              label="Apply Coupon"
              onPress={() => {
                const upper = couponInput.trim().toUpperCase();
                if (OFFERS.some((o) => o.code === upper)) {
                  setSelectedOffer(upper);
                }
                setCouponModal(false);
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F7F6' },
  timerPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: '#1AB68B',
    backgroundColor: '#E6F7F2',
  },
  timerText: { fontSize: 12, fontWeight: '700', color: '#0B4D3F', fontVariant: ['tabular-nums'] },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E5ECE9',
  },
  tripRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  routeTitle: { fontSize: 16, fontWeight: '700', color: '#14201C' },
  routeSub: { fontSize: 12.5, color: '#64746E' },
  vehiclePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: '#EDF6FA',
  },
  vehiclePillText: { fontSize: 11.5, fontWeight: '600', color: '#146C94' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: '#E5ECE9' },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  amountLabel: { fontSize: 14.5, fontWeight: '600', color: '#14201C' },
  amountValue: { fontSize: 17, fontWeight: '800', color: '#14201C' },
  breakupBox: { backgroundColor: '#F7FAF9', borderRadius: 12, padding: 12, gap: 6 },
  breakupLine: { flexDirection: 'row', justifyContent: 'space-between' },
  breakupKey: { fontSize: 12.5, color: '#64746E' },
  breakupVal: { fontSize: 12.5, fontWeight: '700', color: '#14201C' },
  assuredBanner: {
    backgroundColor: '#FBF9F2',
    borderRadius: 18,
    padding: 15,
    gap: 6,
    borderWidth: 1,
    borderColor: '#EFE4C3',
  },
  assuredTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  assuredTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0B4D3F',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  assuredTagText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  addBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#FDECEA',
  },
  addBtnActive: { backgroundColor: '#E6F7F2' },
  addBtnText: { fontSize: 12.5, fontWeight: '700', color: '#B42318' },
  assuredTitle: { fontSize: 14.5, fontWeight: '700', color: '#14201C', marginTop: 2 },
  assuredBullet: { fontSize: 12, color: '#5B6B66' },
  offersHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  offersTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pctIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#1AB68B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
  sectionKicker: { fontSize: 11.5, fontWeight: '700', color: '#64746E', letterSpacing: 0.6 },
  couponLink: { fontSize: 12.5, fontWeight: '700', color: '#D94F43' },
  offerCard: {
    width: 245,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4EAE7',
    backgroundColor: '#FFFFFF',
  },
  offerCardActive: { borderColor: '#1AB68B', backgroundColor: '#F2FBF8' },
  offerCode: { fontSize: 14, fontWeight: '800', color: '#14201C' },
  offerDesc: { fontSize: 11.5, color: '#0B4D3F', fontWeight: '500' },
  payOptionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  payBrandIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F2F6F5',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E4EAE7',
  },
  payOptionName: { fontSize: 15, fontWeight: '700', color: '#14201C' },
  payOptionSub: { fontSize: 12, color: '#64746E' },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#BDC7C3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: { borderColor: '#0B4D3F' },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#0B4D3F' },
  payPrimaryBtn: {
    height: 50,
    borderRadius: 14,
    backgroundColor: '#0B4D3F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  payPrimaryText: { fontSize: 15.5, fontWeight: '700', color: '#FFFFFF' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(10, 20, 17, 0.45)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20, gap: 14 },
  modalTitle: { fontSize: 17, fontWeight: '700', color: '#14201C' },
  couponField: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: '600',
    color: '#14201C',
  },
});
