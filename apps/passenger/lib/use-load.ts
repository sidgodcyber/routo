import { type RoutoClient, friendlyError, useSession } from '@routo/mobile';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads something whenever the screen comes into view, and again every
 * `refreshMs` while it stays in view (the seat map, so seats others take turn
 * grey without a tap). Only the latest answer is kept.
 */
export function useLoad<T>(
  load: (client: RoutoClient) => Promise<T>,
  deps: readonly unknown[],
  { refreshMs, enabled = true }: { refreshMs?: number; enabled?: boolean } = {},
) {
  const { client, serverIsLocal } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  // The caller's deps decide when `load` is a new function.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);

  const reload = useCallback(async () => {
    if (!enabled) return;
    const read = ++latest.current;
    try {
      const next = await run(client);
      if (read === latest.current) {
        setData(next);
        setError(null);
      }
    } catch (e) {
      if (read === latest.current) setError(friendlyError(e, { serverIsLocal }));
    }
  }, [client, enabled, run, serverIsLocal]);

  useFocusEffect(
    useCallback(() => {
      if (!enabled) return undefined;
      void reload();
      if (refreshMs === undefined) return undefined;
      const timer = setInterval(() => void reload(), refreshMs);
      return () => clearInterval(timer);
    }, [reload, refreshMs, enabled]),
  );

  return { data, error, reload };
}

/** The current time, ticking every second, for countdowns. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
