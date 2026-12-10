import { SessionProvider, createRoutoClient, isLoopback, readSupabaseConfig, useSession } from '@routo/mobile';
import { BRAND, partnerStep } from '@routo/shared';
import { LoadingScreen, MessageScreen, colors, fontFamily, useBrandFonts } from '@routo/ui';
import Constants from 'expo-constants';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
// Defines the background location task as soon as the JavaScript loads (D77).
import { DemoProvider, useDemo } from '../lib/demo.tsx';
import { sendWaitingPositions } from '../lib/tracking.ts';

void SplashScreen.preventAutoHideAsync();

const config = readSupabaseConfig(Constants.expoConfig?.extra);
const client = config.ok ? createRoutoClient(config.config) : null;

export default function RootLayout() {
  // The splash stays up until Manrope and Inter are ready, so no screen shows the system font first.
  const fontsReady = useBrandFonts();
  if (!fontsReady) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <DemoProvider>
        {config.ok && client !== null ? (
          <SessionProvider client={client} serverIsLocal={isLoopback(config.config.url)}>
            <Navigator />
          </SessionProvider>
        ) : (
          <NotSetUp problem={config.ok ? 'Could not start.' : config.problem} />
        )}
      </DemoProvider>
    </SafeAreaProvider>
  );
}

function NotSetUp({ problem }: { problem: string }) {
  const { enterDemo } = useDemo();
  useEffect(() => void SplashScreen.hideAsync(), []);
  return (
    <MessageScreen
      title={`${BRAND.partnerName} is not set up`}
      body={problem}
      {...(__DEV__ && { secondaryActionLabel: 'Open demo mode (sample data)', onSecondaryAction: enterDemo })}
    />
  );
}

/** Screens opened from the tabs get a header with a back button. */
const withHeader = {
  headerShown: true,
  headerTintColor: colors.primary,
  headerStyle: { backgroundColor: colors.card },
  headerShadowVisible: false,
  headerTitleStyle: { fontFamily: fontFamily.headingSemi, color: colors.primary },
} as const;

/** Signed out: sign-in. New account: profile. Not a driver yet: onboarding. Otherwise the tabs (partnerStep in packages/shared). */
function Navigator() {
  // Positions recorded without signal on an earlier run go up as soon as the app opens (D79).
  useEffect(() => {
    void sendWaitingPositions();
  }, []);
  const { state, accountError, refreshAccount } = useSession();
  const { demoActive, enterDemo } = useDemo();
  // Demo mode previews every partner screen with sample data, with no backend or sign-in.
  const step = demoActive ? 'ready' : partnerStep(state);

  useEffect(() => {
    if (step !== 'loading' || accountError !== null) void SplashScreen.hideAsync();
  }, [step, accountError]);

  if (step === 'loading') {
    return accountError === null ? (
      <LoadingScreen />
    ) : (
      <MessageScreen
        title="Could not load your account"
        body={accountError}
        actionLabel="Try again"
        onAction={() => void refreshAccount()}
        {...(__DEV__ && { secondaryActionLabel: 'Open demo mode (sample data)', onSecondaryAction: enterDemo })}
      />
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={step === 'sign-in'}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'complete-profile'}>
        <Stack.Screen name="complete-profile" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'onboarding'}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'ready'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="edit-profile" options={{ presentation: 'modal' }} />
        <Stack.Screen name="documents" options={{ ...withHeader, title: 'Your documents' }} />
        <Stack.Screen name="upload" options={{ ...withHeader, title: 'Upload' }} />
        <Stack.Screen name="vehicles/new" options={{ ...withHeader, title: 'Add a vehicle' }} />
        <Stack.Screen name="vehicles/[id]" options={{ ...withHeader, title: 'Vehicle' }} />
        <Stack.Screen name="trips/new" options={{ ...withHeader, title: 'New trip' }} />
        <Stack.Screen name="trips/[id]" options={{ ...withHeader, title: 'Trip' }} />
        <Stack.Screen name="chain-requests" options={{ ...withHeader, title: 'Chain requests' }} />
        <Stack.Screen name="start/[id]" options={{ ...withHeader, title: 'Start trip' }} />
        <Stack.Screen name="manifest/[id]" options={{ ...withHeader, title: 'Passenger list' }} />
        <Stack.Screen name="payout-account" options={{ ...withHeader, title: 'Bank or UPI' }} />
        <Stack.Screen name="complaints/index" options={{ ...withHeader, title: 'Your complaints' }} />
        <Stack.Screen name="complaints/new" options={{ ...withHeader, title: 'Report a problem' }} />
      </Stack.Protected>
    </Stack>
  );
}
