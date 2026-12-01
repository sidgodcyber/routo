'use client';

import { useActionState } from 'react';
import { type SignInState, signIn } from './actions.ts';

export function SignInForm({ notice }: { notice: string | null }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, { error: notice, email: '' });
  return (
    <form action={action} noValidate>
      <div className="field">
        <label htmlFor="email">Work email</label>
        <input id="email" name="email" type="email" className="input" autoComplete="username" defaultValue={state.email} required />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" className="input" autoComplete="current-password" required />
      </div>
      {state.error !== null && (
        <p className="form-error" role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="btn primary" disabled={pending}>
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
