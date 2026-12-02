import { usePhoneSignIn } from '@routo/mobile';
import { BRAND } from '@routo/shared';
import { PhoneSignInScreen } from '@routo/ui';

export default function SignIn() {
  return (
    <PhoneSignInScreen
      {...usePhoneSignIn()}
      appName={BRAND.partnerName}
      brandLabel="Partner"
      tagline={`${BRAND.partnerTagline} Use the same number as in ${BRAND.name}.`}
    />
  );
}
