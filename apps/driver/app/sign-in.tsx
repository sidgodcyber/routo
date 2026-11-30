import { usePhoneSignIn } from '@routo/mobile';
import { PhoneSignInScreen } from '@routo/ui';

export default function SignIn() {
  return (
    <PhoneSignInScreen
      {...usePhoneSignIn()}
      appName="Routo Partner"
      tagline="List your trips and fill your seats. Use the same number as in Routo."
    />
  );
}
