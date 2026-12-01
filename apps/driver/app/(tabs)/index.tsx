import { type TripSummary, fetchMyTrips, friendlyError, useSession } from '@routo/mobile';
import { type PartnerStage, formatINR, formatIndiaDateTime, formatRegistration, partnerStage } from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, ListRow, LoadingScreen, Screen, StatusBadge } from '@routo/ui';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { TRIP_STATUS, VEHICLE_STATUS } from '../../lib/labels.ts';
import { usePartnerData } from '../../lib/use-partner-data.ts';

/**
 * Routo Partner's home. Until the driver and a vehicle are approved it shows
 * the next step; after that, creating trips and the driver's trips.
 */
export default function Trips() {
  const { data, error } = usePartnerData();
  const router = useRouter();

  if (data === null) {
    return error === null ? <LoadingScreen /> : (
      <Screen>
        <ErrorBanner message={error} />
      </Screen>
    );
  }

  const stage = partnerStage(data.driver?.kyc_status ?? null, data.vehicles);
  return (
    <Screen>
      <AppText variant="title">Your trips</AppText>
      <ErrorBanner message={error} />
      {stage.stage === 'ready' ? (
        <TripList onCreate={() => router.push('/trips/new')} onOpen={(id) => router.push(`/trips/${id}` as Href)} />
      ) : (
        <NextStep
          stage={stage}
          rejectionReason={data.driver?.kyc_rejection_reason ?? null}
          vehicles={data.vehicles}
          go={(href) => router.push(href)}
        />
      )}
    </Screen>
  );
}

function NextStep({
  stage,
  rejectionReason,
  vehicles,
  go,
}: {
  stage: Exclude<PartnerStage, { stage: 'ready' }>;
  rejectionReason: string | null;
  vehicles: { id: string; registration_number: string; model: string; status: keyof typeof VEHICLE_STATUS }[];
  go: (href: Href) => void;
}) {
  switch (stage.stage) {
    case 'documents':
      return (
        <Card>
          <AppText variant="heading">{stage.rejected ? 'Your documents need changes' : 'Get verified'}</AppText>
          {stage.rejected && rejectionReason !== null && <AppText>Routo says: {rejectionReason}</AppText>}
          <AppText tone="muted">
            Upload your driving licence, police verification and a photo of yourself, then send them for review.
          </AppText>
          <Button label={stage.rejected ? 'Fix your documents' : 'Upload documents'} onPress={() => go('/documents')} />
        </Card>
      );
    case 'in-review':
      return (
        <Card>
          <AppText variant="heading">Routo is checking your documents</AppText>
          <AppText tone="muted">
            You can add your vehicle while you wait. You can list trips once you and your vehicle are approved.
          </AppText>
          <Button label="Add a vehicle" onPress={() => go('/vehicles/new')} />
          <Button label="See your documents" variant="secondary" onPress={() => go('/documents')} />
        </Card>
      );
    case 'suspended':
      return (
        <Card>
          <AppText variant="heading">Your account is on hold</AppText>
          <AppText tone="muted">You cannot list trips for now. Contact Routo to find out why.</AppText>
        </Card>
      );
    case 'add-vehicle':
      return (
        <Card>
          <AppText variant="heading">You are verified. Add your vehicle</AppText>
          <AppText tone="muted">
            Only commercial (yellow-plate) vehicles. You will need photos of its RC, permit and insurance.
          </AppText>
          <Button label="Add a vehicle" onPress={() => go('/vehicles/new')} />
        </Card>
      );
    case 'vehicle-in-review':
      return (
        <Card>
          <AppText variant="heading">Routo is checking your vehicle</AppText>
          <AppText tone="muted">Make sure its RC, permit and insurance are uploaded. You can list trips once it is approved.</AppText>
          {vehicles.map((v) => (
            <ListRow
              key={v.id}
              title={formatRegistration(v.registration_number)}
              detail={v.model}
              right={<StatusBadge {...VEHICLE_STATUS[v.status]} />}
              onPress={() => go(`/vehicles/${v.id}` as Href)}
            />
          ))}
        </Card>
      );
  }
}

function TripList({ onCreate, onOpen }: { onCreate: () => void; onOpen: (id: string) => void }) {
  const { client, userId, serverIsLocal } = useSession();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (userId === null) return;
      let active = true;
      fetchMyTrips(client, userId)
        .then((next) => active && (setTrips(next), setError(null)))
        .catch((e: unknown) => active && setError(friendlyError(e, { serverIsLocal })));
      return () => {
        active = false;
      };
    }, [client, userId, serverIsLocal]),
  );

  return (
    <>
      <Button label="Create a trip" onPress={onCreate} />
      <ErrorBanner message={error} />
      {trips !== null && (
        <Card>
          {trips.length === 0 ? (
            <AppText tone="muted">No upcoming trips. Create one and passengers can book its seats.</AppText>
          ) : (
            trips.map((t) => (
              <ListRow
                key={t.id}
                title={`${t.origin} → ${t.destination}`}
                detail={`${formatIndiaDateTime(new Date(t.departureAt))}${t.basePricePaise === null ? '' : ` · ${formatINR(t.basePricePaise)} a seat`}`}
                right={<StatusBadge {...TRIP_STATUS[t.status]} />}
                onPress={() => onOpen(t.id)}
              />
            ))
          )}
        </Card>
      )}
    </>
  );
}
