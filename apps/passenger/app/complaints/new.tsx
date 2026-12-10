import { raiseComplaint, useAction, useSession } from '@routo/mobile';
import { PASSENGER_COMPLAINT_CATEGORIES } from '@routo/shared';
import { ComplaintFormScreen } from '@routo/ui';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';

/** Reporting a problem with a booking (D102). The booking screen passes the booking and a line saying which it is. */
export default function NewComplaint() {
  const { bookingId, about } = useLocalSearchParams<{ bookingId: string; about?: string }>();
  const { client } = useSession();
  const router = useRouter();
  const send = useAction();
  return (
    <ComplaintFormScreen
      about={about ?? 'About your booking'}
      categories={PASSENGER_COMPLAINT_CATEGORIES}
      busy={send.busy}
      error={send.error}
      onSos={() => router.push({ pathname: '/sos', params: { bookingId } })}
      onSubmit={(category, description) =>
        void send.run(() => raiseComplaint(client, bookingId, category, description).then(() => undefined)).then((ok) => {
          if (ok) router.replace('/complaints' as Href);
        })
      }
    />
  );
}
