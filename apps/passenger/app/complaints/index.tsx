import { type MyComplaint, fetchMyComplaints } from '@routo/mobile';
import { AppText, ComplaintList, ErrorBanner, LoadingScreen, Screen } from '@routo/ui';
import { useLoad } from '../../lib/use-load.ts';

/** The passenger's complaints, with where each stands and the decision (D102). */
export default function Complaints() {
  const complaints = useLoad<MyComplaint[]>((c) => fetchMyComplaints(c), []);
  if (complaints.data === null && complaints.error === null) return <LoadingScreen />;
  return (
    <Screen>
      <AppText tone="secondary">Our team replies within 48 hours and writes its decision here.</AppText>
      <ErrorBanner message={complaints.error} />
      {complaints.data !== null && <ComplaintList items={complaints.data} />}
    </Screen>
  );
}
