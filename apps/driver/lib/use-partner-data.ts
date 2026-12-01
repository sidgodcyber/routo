import { type PartnerData, fetchPartnerData, friendlyError, useSession } from '@routo/mobile';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

/**
 * The driver's KYC status, documents and vehicles, read again whenever the
 * screen comes into view, so a screen never shows what was true before an
 * upload or a review.
 */
export function usePartnerData() {
  const { client, userId, serverIsLocal } = useSession();
  const [data, setData] = useState<PartnerData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (userId === null) return;
    const read = ++latest.current;
    try {
      const next = await fetchPartnerData(client, userId);
      if (read === latest.current) {
        setData(next);
        setError(null);
      }
    } catch (e) {
      if (read === latest.current) setError(friendlyError(e, { serverIsLocal }));
    }
  }, [client, userId, serverIsLocal]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, error, reload };
}
