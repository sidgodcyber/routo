import { formatINR } from '@routo/shared';
import { AppText, BottomBar, Button, Card, JourneyLine, MessageScreen, Notice, PREVIEW_JOURNEY, PriceTag, Screen, ValueRow, previewTotalPaise, spacing } from '@routo/ui';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

/**
 * Phase 9 design preview (D95): a connected journey as one itinerary, with
 * the transfer, the connection time and the total. Static sample data; no
 * booking logic. Development builds only.
 */
export default function ConnectedJourneyPreview() {
  const router = useRouter();
  if (!__DEV__) return <MessageScreen title="Not available" body="Connected journeys come in a later version." />;
  const j = PREVIEW_JOURNEY;
  const [first, second] = j.legs;
  const total = previewTotalPaise(j);

  return (
    <Screen
      footer={
        <BottomBar>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <AppText variant="small" tone="secondary">
              Total for {j.passengers === 1 ? '1 passenger' : `${j.passengers} passengers`}, both rides
            </AppText>
            <PriceTag amount={formatINR(total)} large />
          </View>
          <Button label="Book journey" icon="arrow-forward" onPress={() => router.push('/preview/connected-confirmation')} />
        </BottomBar>
      }
    >
      <Notice icon="construct-outline">Design preview with sample data. Connected journeys are built in Phase 9 and cannot be booked yet.</Notice>
      <View style={{ gap: spacing.xs }}>
        <AppText variant="title">{j.title}</AppText>
        <AppText tone="secondary">
          {j.day} · two rides, one booking
        </AppText>
      </View>

      <Card>
        <JourneyLine
          stops={[
            { time: first.fromTime, place: first.from, detail: 'Get on' },
            { time: first.toTime, place: first.to, detail: `Change here: ${j.transfer.wait}`, transfer: true },
            { time: second.toTime, place: second.to, detail: 'Get off' },
          ]}
          legs={[
            { label: `${first.vehicle} · ${first.duration}`, aside: formatINR(first.pricePaise), icon: 'car-outline' },
            { label: `${second.vehicle} · ${second.duration}`, aside: formatINR(second.pricePaise), icon: 'car-outline' },
          ]}
        />
      </Card>

      <Card soft>
        <AppText variant="heading">One connected journey, one booking</AppText>
        <AppText variant="small" tone="secondary">
          You pay once for both rides and get one booking reference. What happens if the first ride runs late is decided with Phase 9.
        </AppText>
      </Card>

      <Card>
        <ValueRow label={`${first.from} to ${first.to}`} value={formatINR(first.pricePaise)} />
        <ValueRow label={`${second.from} to ${second.to}`} value={formatINR(second.pricePaise)} />
        <ValueRow label="Total, GST included" value={formatINR(total)} strong />
      </Card>
    </Screen>
  );
}
