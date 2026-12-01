/**
 * What the sign-in, profile and account screens in packages/ui need, ready to
 * spread into them: `<PhoneSignInScreen {...usePhoneSignIn()} appName="Routo" … />`.
 */
import { type ProfileForm, type ProfileFormInput, profileFormInputFrom } from '@routo/shared';
import { useState } from 'react';
import { friendlyError, requestOtp, saveProfile, verifyOtp } from './auth.ts';
import { useSession } from './session.tsx';

/**
 * Runs one call at a time, keeping its busy flag and a readable error
 * (friendlyError). `run` resolves to whether the call succeeded.
 */
export function useAction() {
  const { serverIsLocal } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(call: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await call();
      return true;
    } catch (e) {
      setError(friendlyError(e, { serverIsLocal }));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}

export function usePhoneSignIn() {
  const { client } = useSession();
  const { busy, error, setError, run } = useAction();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');

  return {
    step,
    phone,
    busy,
    error,
    onSubmitPhone: (nationalNumber: string) => {
      void run(() => requestOtp(client, nationalNumber)).then((ok) => {
        if (!ok) return;
        setPhone(nationalNumber);
        setStep('code');
      });
    },
    // On success the session changes and the app moves on by itself.
    onSubmitCode: (code: string) => void run(() => verifyOtp(client, phone, code)),
    onResendCode: () => void run(() => requestOtp(client, phone)),
    onChangeNumber: () => {
      setError(null);
      setStep('phone');
    },
  };
}

/** For completing a new profile, or editing it later. */
export function useProfileEditor({ onSaved }: { onSaved?: () => void } = {}) {
  const { client, userId, account, refreshAccount } = useSession();
  const { busy, error, run } = useAction();
  const initial: ProfileFormInput = profileFormInputFrom(account);

  return {
    initial,
    busy,
    error,
    onSubmit: (form: ProfileForm) => {
      if (userId === null) return;
      void run(async () => {
        await saveProfile(client, userId, form);
        await refreshAccount();
      }).then((ok) => ok && onSaved?.());
    },
  };
}

export function useSignOut() {
  const { signOut } = useSession();
  const { busy, error, run } = useAction();
  return { busy, error, onSignOut: () => void run(signOut) };
}
