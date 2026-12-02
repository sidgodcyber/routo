import { usePhoneSignIn } from '@routo/mobile';
import { BRAND } from '@routo/shared';
import { PhoneSignInScreen } from '@routo/ui';

export default function SignIn() {
  return <PhoneSignInScreen {...usePhoneSignIn()} appName={BRAND.name} tagline={BRAND.tagline} />;
}
