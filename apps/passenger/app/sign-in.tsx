import { usePhoneSignIn } from '@routo/mobile';
import { BRAND } from '@routo/shared';
import { AppText, Button, PhoneSignInScreen, Stack } from '@routo/ui';
import { useRouter } from 'expo-router';
import { useDemo } from '../lib/demo.tsx';

export default function SignIn() {
  const router = useRouter();
  const { enterDemo } = useDemo();
  const footer = __DEV__ ? (
    <Stack gap="sm">
      <Button label="Open the demo app (sample data)" variant="secondary" onPress={enterDemo} />
      <Button label="Design preview: connected journey" variant="quiet" onPress={() => router.push('/preview/connected-journey')} />
      <AppText variant="caption" tone="muted" center>
        Demo mode runs without a server: every screen uses sample data.
      </AppText>
    </Stack>
  ) : undefined;

  return (
    <PhoneSignInScreen
      {...usePhoneSignIn()}
      appName={BRAND.name}
      tagline={BRAND.tagline}
      {...(footer !== undefined && { footer })}
    />
  );
}
