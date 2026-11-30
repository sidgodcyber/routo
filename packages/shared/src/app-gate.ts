import { type Account, isDriver } from './auth.ts';

/**
 * Which screen the apps show, from what they know about the person. Both apps
 * use it, so they cannot disagree about who is signed in or what is missing.
 */

/** What the app knows about the session. */
export type SessionState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  /** `account` is null while my_account() is still being read. */
  | { status: 'signed-in'; account: Pick<Account, 'profile_complete' | 'roles'> | null };

export type SignInStep = 'loading' | 'sign-in' | 'complete-profile' | 'ready';

/** Sign-in comes first, then a name and gender, then the app itself. */
export function signInStep(session: SessionState): SignInStep {
  switch (session.status) {
    case 'loading':
      return 'loading';
    case 'signed-out':
      return 'sign-in';
    case 'signed-in':
      if (session.account === null) return 'loading';
      return session.account.profile_complete ? 'ready' : 'complete-profile';
  }
}

export type PartnerStep = SignInStep | 'onboarding';

/**
 * Routo Partner: the same steps, then onboarding until the person has started
 * KYC (which makes them a driver, D18). Everyone else is a passenger only.
 */
export function partnerStep(session: SessionState): PartnerStep {
  const step = signInStep(session);
  if (step !== 'ready' || session.status !== 'signed-in' || session.account === null) return step;
  return isDriver(session.account) ? 'ready' : 'onboarding';
}
