import type { Account, SessionState } from '@routo/shared';
import type { Session } from '@supabase/supabase-js';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type RoutoClient, fetchAccount, friendlyError, signOut as signOutCall } from './auth.ts';
import { refreshSessionWhileActive } from './client.ts';

export interface SessionContextValue {
  client: RoutoClient;
  /** True when the app talks to a Supabase on this computer, for clearer network errors. */
  serverIsLocal: boolean;
  state: SessionState;
  userId: string | null;
  account: Account | null;
  /** Set when the account could not be read, e.g. no network. */
  accountError: string | null;
  refreshAccount: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({
  client,
  serverIsLocal,
  children,
}: {
  client: RoutoClient;
  serverIsLocal: boolean;
  children: ReactNode;
}) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [account, setAccount] = useState<Account | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const userId = session?.user.id ?? null;

  useEffect(() => refreshSessionWhileActive(client), [client]);

  useEffect(() => {
    let active = true;
    client.auth
      .getSession()
      .then(({ data }) => active && setSession(data.session))
      .catch(() => active && setSession(null));
    // Only store the session here: Supabase warns against calling it from inside this callback.
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  // Only the latest read may update the account, so a slow read started for
  // someone who has since signed out can never show their details to the next person.
  const latestRead = useRef(0);

  const refreshAccount = useCallback(async () => {
    const read = ++latestRead.current;
    try {
      setAccountError(null);
      const next = await fetchAccount(client);
      if (read === latestRead.current) setAccount(next);
    } catch (error) {
      if (read === latestRead.current) setAccountError(friendlyError(error, { serverIsLocal }));
    }
  }, [client, serverIsLocal]);

  // Read the account whenever a different person signs in.
  useEffect(() => {
    latestRead.current += 1; // abandon any read still running for the previous person
    setAccount(null);
    setAccountError(null);
    if (userId !== null) void refreshAccount();
  }, [userId, refreshAccount]);

  const signOut = useCallback(async () => {
    await signOutCall(client);
  }, [client]);

  const value = useMemo<SessionContextValue>(() => {
    const state: SessionState =
      session === undefined
        ? { status: 'loading' }
        : session === null
          ? { status: 'signed-out' }
          : { status: 'signed-in', account };
    return { client, serverIsLocal, state, userId, account, accountError, refreshAccount, signOut };
  }, [client, serverIsLocal, session, userId, account, accountError, refreshAccount, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (value === null) throw new Error('useSession() must be used inside <SessionProvider>');
  return value;
}
