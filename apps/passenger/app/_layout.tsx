import { SessionProvider, createRoutoClient, isLoopback, readSupabaseConfig, useSession } from '@routo/mobile';
import { BRAND, signInStep } from '@routo/shared';
import { LoadingScreen, MessageScreen, colors, fontFamily, useBrandFonts } from '@routo/ui';
import Constants from 'expo-constants';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DemoProvider, useDemo } from '../lib/demo.tsx';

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
  useEffect(() => void SplashScreen.hideAsync(), []);
  return <MessageScreen title={`${BRAND.name} is not set up`} body={problem} />;
}

const withHeader = {
  headerShown: true,
  headerTintColor: colors.primary,
  headerStyle: { backgroundColor: colors.card },
  headerShadowVisible: false,
  headerTitleStyle: { fontFamily: fontFamily.headingSemi, color: colors.primary },
} as const;

/** Signed out: sign-in. New account: profile. Otherwise the tabs (signInStep in packages/shared). */
function Navigator() {
  const { state, accountError, refreshAccount } = useSession();
  const { demoActive } = useDemo();
  // Demo mode previews every screen with sample data, with no backend or sign-in.
  const step = demoActive ? 'ready' : signInStep(state);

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
      <Stack.Protected guard={step === 'ready'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="edit-profile" options={{ presentation: 'modal' }} />
        <Stack.Screen name="rides" options={{ ...withHeader, title: 'Available rides' }} />
        <Stack.Screen name="trip/[id]/index" options={{ headerShown: false }} />
        <Stack.Screen name="trip/[id]/passengers" options={{ headerShown: false }} />
        <Stack.Screen name="booking/[id]" options={{ ...withHeader, title: 'Your booking' }} />
        <Stack.Screen name="pay/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="track/[id]" options={{ ...withHeader, title: 'Live journey' }} />
        <Stack.Screen name="sos" options={{ ...withHeader, title: 'SOS' }} />
        <Stack.Screen name="chain/index" options={{ ...withHeader, title: 'Chain rides' }} />
        <Stack.Screen name="chain/[id]" options={{ ...withHeader, title: 'Chain journey' }} />
        <Stack.Screen name="chain/create" options={{ ...withHeader, title: 'Request chain route' }} />
        <Stack.Screen name="complaints/index" options={{ ...withHeader, title: 'Your complaints' }} />
        <Stack.Screen name="complaints/new" options={{ ...withHeader, title: 'Report a problem' }} />
      </Stack.Protected>
      {/* Phase 9 design previews, development builds only (D95). Outside the guards, so the
          sign-in screen can open them without a backend. */}
      <Stack.Screen name="preview/connected-journey" options={{ ...withHeader, title: 'Your journey' }} />
      <Stack.Screen name="preview/connected-confirmation" options={{ ...withHeader, title: 'Booked' }} />
    </Stack>
  );
}
