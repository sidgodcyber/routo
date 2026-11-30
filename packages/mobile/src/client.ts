import type { Database } from '@routo/shared';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import type { RoutoClient } from './auth.ts';
import type { SupabaseConfig } from './config.ts';
import { createChunkedSecureStorage } from './secure-storage.ts';

/** The Supabase client for a phone: the session lives in secure storage. */
export function createRoutoClient(config: SupabaseConfig): RoutoClient {
  return createClient<Database>(config.url, config.anonKey, {
    auth: {
      storage: createChunkedSecureStorage(SecureStore),
      autoRefreshToken: true,
      persistSession: true,
      // Phone OTP needs no redirect back into the app.
      detectSessionInUrl: false,
    },
  });
}

/**
 * Refreshes the session only while the app is on screen, as Supabase
 * recommends for React Native. Returns the function that stops it.
 */
export function refreshSessionWhileActive(client: RoutoClient): () => void {
  const apply = (state: string | null | undefined) => {
    if (state === 'active') void client.auth.startAutoRefresh();
    else void client.auth.stopAutoRefresh();
  };
  apply(AppState.currentState);
  const subscription = AppState.addEventListener('change', apply);
  return () => {
    subscription.remove();
    void client.auth.stopAutoRefresh();
  };
}
