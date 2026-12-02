import {
  type CheckoutOrder,
  checkoutPage,
  confirmPayment,
  friendlyError,
  isAppLink,
  parseCheckoutMessage,
  startCheckout,
  useSession,
} from '@routo/mobile';
import { formatINR } from '@routo/shared';
import { AppText, Button, ErrorBanner, Icon, LoadingScreen, MessageScreen, PriceTag, Screen, Stack, colors, spacing } from '@routo/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { WebView } from 'react-native-webview';

type State =
  | { step: 'starting' }
  | { step: 'paying'; order: CheckoutOrder; attempt: number }
  | { step: 'checking' }
  | { step: 'lost'; refundPaise: number }
  | { step: 'problem'; message: string; canRetry: boolean };

/**
 * Paying for held seats with Razorpay Checkout, in a WebView (D71). The
 * server checks Checkout's signature with Razorpay before the booking is
 * confirmed; this screen only passes the result on.
 */
export default function Pay() {
  const router = useRouter();
  const { client, serverIsLocal } = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [state, setState] = useState<State>({ step: 'starting' });
  const [failure, setFailure] = useState<string | null>(null);

  const start = useCallback(() => {
    setState({ step: 'starting' });
    startCheckout(client, id)
      .then((order) => setState((s) => ({ step: 'paying', order, attempt: s.step === 'paying' ? s.attempt + 1 : 0 })))
      .catch((e: unknown) => setState({ step: 'problem', message: friendlyError(e, { serverIsLocal }), canRetry: true }));
  }, [client, id, serverIsLocal]);

  useEffect(start, [start]);

  async function onMessage(data: string) {
    const message = parseCheckoutMessage(data);
    if (message === null) return;
    if (message.type === 'dismissed') {
      router.back();
      return;
    }
    if (message.type === 'failed') {
      // Checkout lets the passenger try another method; the hold stays.
      setFailure(message.description);
      return;
    }
    setState({ step: 'checking' });
    try {
      const result = await confirmPayment(client, {
        orderId: message.razorpay_order_id,
        paymentId: message.razorpay_payment_id,
        signature: message.razorpay_signature,
      });
      if (result.outcome === 'seats_lost' || result.outcome === 'duplicate_refunded') {
        setState({ step: 'lost', refundPaise: result.refundPaise ?? 0 });
        return;
      }
      router.replace({ pathname: '/booking/[id]', params: { id } });
    } catch (e) {
      setState({ step: 'problem', message: friendlyError(e, { serverIsLocal }), canRetry: false });
    }
  }

  switch (state.step) {
    case 'starting':
    case 'checking':
      return <LoadingScreen />;
    case 'lost':
      return (
        <MessageScreen
          title="The seats were taken"
          body={`Your payment arrived after the hold ended, and someone else had taken the seats. ${formatINR(state.refundPaise)} is being refunded to you in full.`}
          actionLabel="See my bookings"
          onAction={() => router.replace('/my-rides')}
        />
      );
    case 'problem':
      return (
        <Screen>
          <Stack gap="lg">
            <AppText variant="title">Payment</AppText>
            <ErrorBanner message={state.message} />
            {state.canRetry && <Button label="Try again" onPress={start} />}
            <Button label="Back to your seats" variant="secondary" onPress={() => router.replace({ pathname: '/booking/[id]', params: { id } })} />
          </Stack>
        </Screen>
      );
    case 'paying':
      return (
        <>
          <View style={{ padding: spacing.lg, gap: spacing.xs, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <AppText variant="small" tone="secondary">
                Booking {state.order.bookingCode}
              </AppText>
              <PriceTag amount={formatINR(state.order.amountPaise)} large />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Icon name="lock-closed-outline" size="sm" color={colors.accentInk} />
              <AppText variant="caption" tone="muted">
                Paid securely through Razorpay
              </AppText>
            </View>
          </View>
          {failure !== null && (
            <Stack gap="sm">
              <ErrorBanner message={`${failure} Your seats are still held: try again or choose another way to pay.`} />
            </Stack>
          )}
          <WebView
            key={state.attempt}
            originWhitelist={['*']}
            source={{ html: checkoutPage(state.order, `Booking ${state.order.bookingCode}`) }}
            onMessage={(e) => void onMessage(e.nativeEvent.data)}
            onShouldStartLoadWithRequest={(request) => {
              // UPI apps open outside the WebView.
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
        </>
      );
  }
}
