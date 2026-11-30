import { SessionProvider, createRoutoClient, isLoopback, readSupabaseConfig, useSession } from '@routo/mobile';
import { partnerStep } from '@routo/shared';
import { LoadingScreen, MessageScreen } from '@routo/ui';
import Constants from 'expo-constants';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

void SplashScreen.preventAutoHideAsync();

const config = readSupabaseConfig(Constants.expoConfig?.extra);
const client = config.ok ? createRoutoClient(config.config) : null;

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {config.ok && client !== null ? (
        <SessionProvider client={client} serverIsLocal={isLoopback(config.config.url)}>
          <Navigator />
        </SessionProvider>
      ) : (
        <NotSetUp problem={config.ok ? 'Could not start.' : config.problem} />
      )}
    </SafeAreaProvider>
  );
}

function NotSetUp({ problem }: { problem: string }) {
  useEffect(() => void SplashScreen.hideAsync(), []);
  return <MessageScreen title="Routo Partner is not set up" body={problem} />;
}

/** Signed out: sign-in. New account: profile. Not a driver yet: onboarding. Otherwise the tabs (partnerStep in packages/shared). */
function Navigator() {
  const { state, accountError, refreshAccount } = useSession();
  const step = partnerStep(state);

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
      <Stack.Protected guard={step === 'onboarding'}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'ready'}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="edit-profile" options={{ presentation: 'modal' }} />
      </Stack.Protected>
    </Stack>
  );
}
