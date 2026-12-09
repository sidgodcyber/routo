import { type TripSummary, fetchMyTrips, friendlyError, useSession } from '@routo/mobile';
import { BRAND, type PartnerStage, formatDayLabel, formatINR, formatRegistration, indiaDate, indiaTime, partnerStage } from '@routo/shared';
import { AppText, Button, Card, ErrorBanner, Icon, ListRow, LoadingScreen, Notice, Screen, StatusBadge, Wordmark, colors, spacing } from '@routo/ui';
import { Pressable, View } from 'react-native';
import { type Href, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useDemo } from '../../lib/demo.tsx';
import { TRIP_STATUS, VEHICLE_STATUS } from '../../lib/labels.ts';
import { usePartnerData } from '../../lib/use-partner-data.ts';

/**
 * The partner app's home. Until the driver and a vehicle are approved it shows
 * the next step; after that, creating trips and the driver's trips.
 */
export default function Trips() {
  const { data, error } = usePartnerData();
  const { demoActive } = useDemo();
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
      <Wordmark height={26} name={BRAND.name} label="Partner" />
      <AppText variant="title">Your trips</AppText>
      {demoActive && (
        <Notice icon="flask-outline">Demo mode: sample trips, passengers and vehicles. Sign out in Profile to leave it.</Notice>
      )}
      <ErrorBanner message={error} />
      {stage.stage === 'ready' ? (
        <TripList
          onCreate={() => router.push('/trips/new')}
          onOpen={(id) => router.push(`/trips/${id}` as Href)}
          onOpenChain={() => router.push('/chain-requests')}
        />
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
          {stage.rejected && rejectionReason !== null && <AppText>{BRAND.name} says: {rejectionReason}</AppText>}
          <AppText tone="muted">
            Upload your driving licence, police verification and a photo of yourself, then send them for review.
          </AppText>
          <Button label={stage.rejected ? 'Fix your documents' : 'Upload documents'} onPress={() => go('/documents')} />
        </Card>
      );
    case 'in-review':
      return (
        <Card>
          <AppText variant="heading">{BRAND.name} is checking your documents</AppText>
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
          <AppText tone="muted">You cannot list trips for now. Contact {BRAND.name} to find out why.</AppText>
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
          <AppText variant="heading">{BRAND.name} is checking your vehicle</AppText>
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

function TripList({ onCreate, onOpen, onOpenChain }: { onCreate: () => void; onOpen: (id: string) => void; onOpenChain: () => void }) {
  const { client, userId, serverIsLocal } = useSession();
  const { demoActive, trips: demoTrips } = useDemo();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (demoActive || userId === null) return;
      let active = true;
      fetchMyTrips(client, userId)
        .then((next) => active && (setTrips(next), setError(null)))
        .catch((e: unknown) => active && setError(friendlyError(e, { serverIsLocal })));
      return () => {
        active = false;
      };
    }, [client, demoActive, userId, serverIsLocal]),
  );

  // Demo trips that have not finished yet, the same set fetchMyTrips returns.
  const shown: TripSummary[] | null = demoActive
    ? demoTrips
        .filter((t) => t.status === 'draft' || t.status === 'scheduled' || t.status === 'booking_closed' || t.status === 'in_progress')
        .map((t) => ({
          id: t.id,
          status: t.status,
          departureAt: t.departureAt,
          origin: t.origin,
          destination: t.destination,
          vehicle: t.vehicle,
          basePricePaise: t.basePricePaise,
          isReturnDeal: t.isReturnDeal,
        }))
    : trips;

  return (
    <>
      {!demoActive && <Button label="Create a trip" onPress={onCreate} icon="add" />}
      <Button label="Chain route requests" variant="secondary" onPress={onOpenChain} icon="git-network-outline" />
      <ErrorBanner message={error} />
      {shown !== null &&
        (shown.length === 0 ? (
          <Card soft>
            <AppText variant="heading">No upcoming trips</AppText>
            <AppText tone="secondary">Create one and passengers can book its seats.</AppText>
          </Card>
        ) : (
          shown.map((t) => {
            const at = new Date(t.departureAt);
            return (
              <Pressable
                key={t.id}
                onPress={() => onOpen(t.id)}
                accessibilityRole="button"
                accessibilityLabel={`${t.origin} to ${t.destination}, ${formatDayLabel(indiaDate(at))} at ${indiaTime(at)}, ${TRIP_STATUS[t.status].label}`}
                style={({ pressed }) => pressed && { opacity: 0.7 }}
              >
                <Card>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        <AppText variant="heading">{t.origin}</AppText>
                        <Icon name="arrow-forward" size="sm" color={colors.accent} />
                        <AppText variant="heading">{t.destination}</AppText>
                      </View>
                      <AppText variant="small" tone="secondary">
                        {formatDayLabel(indiaDate(at))}, {indiaTime(at)} · {t.vehicle}
                      </AppText>
                    </View>
                    <StatusBadge {...TRIP_STATUS[t.status]} />
                  </View>
                  {t.basePricePaise !== null && (
                    <AppText variant="label">
                      {formatINR(t.basePricePaise)} <AppText variant="small" tone="muted">a seat</AppText>
                    </AppText>
                  )}
                </Card>
              </Pressable>
            );
          })
        ))}
    </>
  );
}
