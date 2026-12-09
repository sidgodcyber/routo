import { usePhoneSignIn } from '@routo/mobile';
import { BRAND } from '@routo/shared';
import { AppText, Button, PhoneSignInScreen, Stack } from '@routo/ui';
import { useDemo } from '../lib/demo.tsx';

export default function SignIn() {
  const { enterDemo } = useDemo();
  const footer = __DEV__ ? (
    <Stack gap="sm">
      <Button label="Demo login (sample data)" variant="secondary" onPress={enterDemo} />
      <AppText variant="caption" tone="muted" center>
        No server or OTP needed: opens Doorway Partner with sample trips, passengers and vehicles.
      </AppText>
    </Stack>
  ) : undefined;

  return (
    <PhoneSignInScreen
      {...usePhoneSignIn()}
      appName={BRAND.partnerName}
      brandLabel="Partner"
      tagline={`${BRAND.partnerTagline} Use the same number as in ${BRAND.name}.`}
      {...(footer !== undefined && { footer })}
    />
  );
}
