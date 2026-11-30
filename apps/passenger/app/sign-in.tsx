import { usePhoneSignIn } from '@routo/mobile';
import { PhoneSignInScreen } from '@routo/ui';

export default function SignIn() {
  return <PhoneSignInScreen {...usePhoneSignIn()} appName="Routo" tagline="Ride Together. Split the Fare." />;
}
