import { raiseComplaint, useAction, useSession } from '@routo/mobile';
import { DRIVER_COMPLAINT_CATEGORIES } from '@routo/shared';
import { ComplaintFormScreen } from '@routo/ui';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';

/** Reporting a problem with a booking on the driver's trip (D102). */
export default function NewComplaint() {
  const { bookingId, about } = useLocalSearchParams<{ bookingId: string; about?: string }>();
  const { client } = useSession();
  const router = useRouter();
  const send = useAction();
  return (
    <ComplaintFormScreen
      about={about ?? 'About a booking on your trip'}
      categories={DRIVER_COMPLAINT_CATEGORIES}
      busy={send.busy}
      error={send.error}
      onSubmit={(category, description) =>
        void send.run(() => raiseComplaint(client, bookingId, category, description).then(() => undefined)).then((ok) => {
          if (ok) router.replace('/complaints' as Href);
        })
      }
    />
  );
}
