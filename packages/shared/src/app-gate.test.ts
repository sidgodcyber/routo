import { describe, expect, it } from 'vitest';
import { type SessionState, partnerStep, signInStep } from './app-gate.ts';

const signedIn = (profile_complete: boolean, roles: ('passenger' | 'driver' | 'admin')[] = ['passenger']): SessionState => ({
  status: 'signed-in',
  account: { profile_complete, roles },
});

describe('signInStep', () => {
  it.each<[string, SessionState, string]>([
    ['the session is still being read', { status: 'loading' }, 'loading'],
    ['nobody is signed in', { status: 'signed-out' }, 'sign-in'],
    ['the account is still being read', { status: 'signed-in', account: null }, 'loading'],
    ['the profile has no name yet', signedIn(false), 'complete-profile'],
    ['the profile is complete', signedIn(true), 'ready'],
  ])('when %s', (_, session, step) => {
    expect(signInStep(session)).toBe(step);
  });
});

describe('partnerStep', () => {
  it('follows the same sign-in steps first', () => {
    expect(partnerStep({ status: 'signed-out' })).toBe('sign-in');
    expect(partnerStep(signedIn(false, ['passenger', 'driver']))).toBe('complete-profile');
  });

  it('shows onboarding to someone who has not started KYC', () => {
    expect(partnerStep(signedIn(true, ['passenger']))).toBe('onboarding');
  });

  it('lets a driver in', () => {
    expect(partnerStep(signedIn(true, ['passenger', 'driver']))).toBe('ready');
  });

  it('does not let an admin in without the driver role', () => {
    expect(partnerStep(signedIn(true, ['admin']))).toBe('onboarding');
  });
});
