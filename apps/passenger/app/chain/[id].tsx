import { type ChainClaim, bookChainRide, chainQuote, fetchAvailableClaims, useAction, useSession } from '@routo/mobile';
import { formatINR } from '@routo/shared';
import {
  AppText,
  BottomBar,
  Button,
  Card,
  ChoiceChips,
  ErrorBanner,
  JourneyLine,
  LoadingScreen,
  MessageScreen,
  Notice,
  PriceTag,
  Screen,
  Stack,
  StatusBadge,
  ValueRow,
} from '@routo/ui';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';
import { useLoad } from '../../lib/use-load.ts';

const SEAT_CHOICES = [
  { value: '1A', label: '1A (Front)' },
  { value: '1B', label: '1B (Window)' },
  { value: '2A', label: '2A (Middle)' },
  { value: '2B', label: '2B (Window)' },
] as const;

/** Chain Ride detail: multi-driver itinerary, alight point picker, preferred seat & booking. */
export default function ChainDetail() {
  const router = useRouter();
  const { client } = useSession();
  const { demoActive, chains, bookDemoChain } = useDemo();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { busy, error, run } = useAction();

  const live = useLoad((c) => fetchAvailableClaims(c), [], { enabled: !demoActive });
  const list: ChainClaim[] = demoActive ? chains : (live.data ?? []);
  const claim = list.find((c) => c.id === id) ?? null;

  const waypoints = claim?.waypoint_names ?? claim?.waypoints ?? ['Haldwani', 'Moradabad', 'Delhi'];
  const [alightSeq, setAlightSeq] = useState<string>(String(Math.max(1, waypoints.length - 1)));
  const [seatCode, setSeatCode] = useState<string>('1A');
  // One key per visit: a double tap cannot book the same seats twice.
  const [requestKey] = useState(() => `chain-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const hops = Math.max(1, waypoints.length - 1);
  const targetSeq = Number(alightSeq) || hops;

  const quote = useLoad(
    (c) => chainQuote(c, { claimId: claim!.id, alightAtSeq: targetSeq, passengerCount: 1 }),
    [claim?.id, targetSeq],
    { enabled: !demoActive && claim !== null && claim.status === 'active' },
  );

  if (!demoActive && live.data === null) {
    return live.error === null ? <LoadingScreen /> : <MessageScreen title="Could not load chain ride" body={live.error} />;
  }

  if (claim === null) {
    return <MessageScreen title="Chain ride not found" body="This route claim may have been closed." actionLabel="Go back" onAction={() => router.back()} />;
  }

  const quotedIds = quote.data?.segmentIds ?? [];
  const coveredSegments = quotedIds.length > 0
    ? claim.segments.filter((segment) => quotedIds.includes(segment.id))
    : claim.segments.filter((segment) => segment.start_seq < targetSeq);
  const fallbackFare = coveredSegments.reduce((sum, segment) => sum + segment.price_paise, 0) || claim.price_paise;
  const farePaise = demoActive ? fallbackFare : (quote.data?.farePaise || fallbackFare);
  const canBook = claim.status === 'active' &&
    (quote.data !== null
      ? quote.data.covered && quote.data.seatsAvailable > 0
      : coveredSegments.length > 0 && claim.available_seats > 0);

  const alightOptions = waypoints.slice(1).map((name, idx) => ({
    value: String(idx + 1),
    label: name,
  }));

  function onBook() {
    if (demoActive) {
      const bookingId = bookDemoChain({ claimId: claim!.id, alightAtSeq: targetSeq, seatCode });
      router.replace({ pathname: '/booking/[id]', params: { id: bookingId } });
      return;
    }
    void run(async () => {
      const res = await bookChainRide(client, {
        claimId: claim!.id,
        alightAtSeq: targetSeq,
        passengerCount: 1,
        idempotencyKey: requestKey,
      });
      router.replace({ pathname: '/chain' as never, params: { booked: res.bookingRef } } as Href);
    });
  }

  return (
    <Screen
      footer={
        <BottomBar>
          <ErrorBanner message={error ?? quote.error} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <AppText variant="small" tone="secondary">
              {coveredSegments.length} {coveredSegments.length === 1 ? 'driver leg' : 'driver legs'} · Seat {seatCode}
            </AppText>
            <PriceTag amount={formatINR(farePaise)} large />
          </View>
          <Button
            label={canBook ? 'Book Chain Ride' : 'Waiting for Drivers'}
            onPress={onBook}
            busy={busy}
            disabled={!canBook}
            icon="arrow-forward"
          />
        </BottomBar>
      }
    >
      <Stack gap="lg">
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <AppText variant="title">
              {claim.origin_name?.split(',')[0] ?? 'Origin'} → {claim.destination_name?.split(',')[0] ?? 'Destination'}
            </AppText>
            <StatusBadge label={claim.status === 'active' ? 'Active' : 'Pending'} tone={claim.status === 'active' ? 'good' : 'waiting'} />
          </View>
          <AppText tone="secondary">
            {claim.transfer_wait ?? 'Planned hub transfer'} · {claim.total_duration ?? 'Multi-driver'}
          </AppText>
        </View>

        {claim.status !== 'active' && (
          <Notice icon="time-outline">
            One or more segments on this route are still waiting for a driver to accept. You can check back shortly.
          </Notice>
        )}

        {/* Multi-leg journey map */}
        <Card>
          <AppText variant="heading">Connected itinerary</AppText>
          <JourneyLine
            stops={waypoints.map((place, idx) => ({
              time: `${6 + idx * 2}:00`,
              place,
              detail:
                idx === 0
                  ? 'Boarding hub'
                  : idx === waypoints.length - 1
                    ? 'Final destination'
                    : `Transfer point · ${claim.transfer_wait ?? '15 min buffer'}`,
              transfer: idx > 0 && idx < waypoints.length - 1,
            }))}
            legs={coveredSegments.map((seg, idx) => ({
              label: `Leg ${idx + 1}: ${seg.driver_name ?? 'Verified driver'} · ${seg.vehicle_label ?? 'AC Cab'}`,
              aside: formatINR(seg.price_paise),
              icon: 'car-outline',
            }))}
          />
        </Card>

        {/* Choose drop-off stop & preferred seat */}
        <Card>
          <ChoiceChips label="Drop-off stop" options={alightOptions} selected={alightSeq} onSelect={setAlightSeq} />
          <ChoiceChips label="Preferred seat" options={SEAT_CHOICES} selected={seatCode} onSelect={setSeatCode} />
        </Card>

        <Card>
          {coveredSegments.map((seg, idx) => (
            <ValueRow
              key={seg.id}
              label={`Leg ${idx + 1} (${waypoints[seg.start_seq] ?? `Stop ${seg.start_seq}`} → ${waypoints[seg.end_seq] ?? `Stop ${seg.end_seq}`})`}
              value={formatINR(seg.price_paise)}
            />
          ))}
          <ValueRow label="Total Chain Fare (GST incl.)" value={formatINR(farePaise)} strong />
        </Card>
      </Stack>
    </Screen>
  );
}
