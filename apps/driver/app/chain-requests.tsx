import { type ChainClaim, acceptRouteSegment, fetchAvailableClaims, useAction, useSession } from '@routo/mobile';
import { formatINR } from '@routo/shared';
import { AppText, Button, Card, ChoiceChips, ErrorBanner, LoadingScreen, Notice, Screen, Stack, StatusBadge, Stepper } from '@routo/ui';
import { useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useDemo } from '../lib/demo.tsx';

/** Driver screen: view open passenger Chain Route Claims and accept a segment. */
export default function ChainRequests() {
  const { client } = useSession();
  const { demoActive, claims: demoClaims, acceptSegment } = useDemo();
  const [claims, setClaims] = useState<ChainClaim[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [seats, setSeats] = useState(4);
  const [selectedStart, setSelectedStart] = useState<Record<string, string>>({});
  const accept = useAction();
  const [acceptedMsg, setAcceptedMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (demoActive) return;
    try {
      setClaims(await fetchAvailableClaims(client));
      setLoadErr(null);
    } catch (e: unknown) {
      setLoadErr(e instanceof Error ? e.message : 'Could not load chain route requests.');
    }
  }, [client, demoActive]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!demoActive && claims === null && loadErr === null) return <LoadingScreen />;
  const shownClaims = demoActive ? demoClaims : (claims ?? []);

  return (
    <Screen>
      <Stack gap="lg">
        <Stack gap="xs">
          <AppText variant="title">Chain Route Requests</AppText>
          <AppText tone="secondary">
            {demoActive
              ? 'Demo mode: two sample requests from passengers. Accepting one is only local.'
              : "Accept a highway segment on a passenger's multi-driver chain route."}
          </AppText>
        </Stack>

        {acceptedMsg !== null && <Notice icon="checkmark-circle-outline">{acceptedMsg}</Notice>}
        <ErrorBanner message={loadErr ?? accept.error} />

        {shownClaims.length === 0 ? (
          <Card soft>
            <AppText variant="heading">No open chain requests right now</AppText>
            <AppText tone="secondary">When passengers request custom multi-stop routes, they appear here.</AppText>
          </Card>
        ) : (
          shownClaims.map((claim) => {
            const hops = claim.waypoint_names?.length ? claim.waypoint_names : claim.waypoints;
            const segOptions = hops.slice(0, -1).map((h, idx) => ({
              value: String(idx),
              label: `Leg ${idx + 1} (${h} → ${hops[idx + 1] ?? 'End'})`,
            }));
            const startSeq = Number(selectedStart[claim.id] ?? '0');

            return (
              <Card key={claim.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <AppText variant="heading">{hops.length - 1} segments</AppText>
                  <StatusBadge label={claim.status} tone={claim.status === 'active' ? 'good' : 'waiting'} />
                </View>
                <AppText variant="small" tone="secondary">
                  Total route budget: {formatINR(claim.price_paise)} · {claim.segments_count} segment(s) claimed
                </AppText>

                <ChoiceChips
                  label="Choose segment to drive"
                  options={segOptions}
                  selected={String(startSeq)}
                  onSelect={(val) => setSelectedStart((prev) => ({ ...prev, [claim.id]: val }))}
                />

                <Stepper label="Seats to offer" value={seats} min={1} max={6} onChange={setSeats} unit={['seat', 'seats']} />

                <Button
                  label="Accept Segment"
                  busy={accept.busy}
                  onPress={() => {
                    if (demoActive) {
                      const res = acceptSegment(claim.id, startSeq, seats);
                      if (res !== null) setAcceptedMsg(`Accepted segment (${formatINR(res.pricePaise)}/seat).`);
                      return;
                    }
                    void accept.run(async () => {
                      const res = await acceptRouteSegment(client, {
                        claimId: claim.id,
                        startSeq,
                        endSeq: startSeq + 1,
                        seatsAvailable: seats,
                      });
                      setAcceptedMsg(
                        `Accepted segment (${formatINR(res.pricePaise)}/seat).${res.claimActive ? ' The route is now open for bookings.' : ''}`,
                      );
                      await load();
                    });
                  }}
                />
              </Card>
            );
          })
        )}
      </Stack>
    </Screen>
  );
}
