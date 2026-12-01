import 'server-only';
import { type Account, accountSchema, isAdmin } from '@routo/shared';
import { redirect } from 'next/navigation';
import type { AdminClient } from './kyc-review.ts';
import { serverClient } from './supabase.ts';

export interface Staff {
  client: AdminClient;
  account: Account;
  email: string;
}

/**
 * The signed-in admin, checked with Supabase on every request (getUser asks
 * the auth server; it never trusts the cookie alone). Anyone else goes to the
 * sign-in page. Row level security still decides what each query may do.
 */
export async function requireAdmin(): Promise<Staff> {
  const client = await serverClient();
  const { data } = await client.auth.getUser();
  if (data.user === null) redirect('/sign-in');

  const { data: raw, error } = await client.rpc('my_account');
  const account = error ? null : accountSchema.safeParse(raw);
  if (account === null || !account.success || !isAdmin(account.data)) redirect('/sign-in?reason=not-admin');
  return { client, account: account.data, email: data.user.email ?? '' };
}
