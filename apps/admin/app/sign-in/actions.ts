'use server';

import { BRAND, accountSchema, isAdmin, staffSignInSchema } from '@routo/shared';
import { redirect } from 'next/navigation';
import { serverClient } from '../../lib/supabase.ts';

export interface SignInState {
  error: string | null;
  email: string;
}

/** Email and password, for staff accounts made with `pnpm staff:create` (D21). Admins only. */
export async function signIn(_previous: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get('email') ?? '').trim();
  const parsed = staffSignInSchema.safeParse({ email, password: String(form.get('password') ?? '') });
  if (!parsed.success) return { error: 'Enter your work email and your password.', email };

  const client = await serverClient();
  const { error } = await client.auth.signInWithPassword(parsed.data);
  if (error) {
    return {
      error:
        error.code === 'invalid_credentials'
          ? 'That email and password do not match a staff account.'
          : error.status === 429
            ? 'Too many attempts. Wait a minute, then try again.'
            : 'Could not sign in. Try again.',
      email,
    };
  }

  const { data } = await client.rpc('my_account');
  const account = accountSchema.safeParse(data);
  if (!account.success || !isAdmin(account.data)) {
    await client.auth.signOut();
    return { error: `This account is not a ${BRAND.name} admin.`, email };
  }
  redirect('/');
}

export async function signOut(): Promise<void> {
  const client = await serverClient();
  await client.auth.signOut();
  redirect('/sign-in');
}
