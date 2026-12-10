import { type MyComplaint, fetchMyComplaints, friendlyError, useSession } from '@routo/mobile';
import { AppText, ComplaintList, ErrorBanner, LoadingScreen, Screen } from '@routo/ui';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/** The driver's complaints, with where each stands and the decision (D102). */
export default function Complaints() {
  const { client, serverIsLocal } = useSession();
  const [items, setItems] = useState<MyComplaint[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      fetchMyComplaints(client)
        .then((next) => {
          if (!live) return;
          setItems(next);
          setError(null);
        })
        .catch((e: unknown) => live && setError(friendlyError(e, { serverIsLocal })));
      return () => {
        live = false;
      };
    }, [client, serverIsLocal]),
  );

  if (items === null && error === null) return <LoadingScreen />;
  return (
    <Screen>
      <AppText tone="secondary">Our team replies within 48 hours and writes its decision here.</AppText>
      <ErrorBanner message={error} />
      {items !== null && <ComplaintList items={items} />}
    </Screen>
  );
}
