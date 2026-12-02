import { formatINR } from '@routo/shared';
import {
  AppText,
  Card,
  Icon,
  JourneyLine,
  MessageScreen,
  Notice,
  PREVIEW_JOURNEY,
  PriceTag,
  Screen,
  colors,
  previewTotalPaise,
  spacing,
} from '@routo/ui';
import { View } from 'react-native';

/** Phase 9 design preview (D95): the confirmation of a connected journey. Static; development builds only. */
export default function ConnectedConfirmationPreview() {
  if (!__DEV__) return <MessageScreen title="Not available" body="Connected journeys come in a later version." />;
  const j = PREVIEW_JOURNEY;
  const [first, second] = j.legs;
  return (
    <Screen>
      <Notice icon="construct-outline">Design preview with sample data. Nothing was booked.</Notice>
      <View style={{ alignItems: 'center', gap: spacing.sm }}>
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: colors.soft,
            borderWidth: 2,
            borderColor: colors.accent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="checkmark" size="lg" color={colors.accentInk} />
        </View>
        <AppText variant="display" center>
          Your journey is booked
        </AppText>
        <AppText tone="secondary" center>
          {j.title}, two rides with one change
        </AppText>
      </View>
      <Card>
        <JourneyLine
          stops={[
            { time: first.fromTime, place: first.from, detail: 'Ride 1: get on' },
            { time: first.toTime, place: first.to, detail: `Change: ${j.transfer.wait}`, transfer: true },
            { time: second.toTime, place: second.to, detail: 'Ride 2: get off' },
          ]}
          legs={[
            { label: `${first.vehicle} · ${first.duration}`, icon: 'car-outline' },
            { label: `${second.vehicle} · ${second.duration}`, icon: 'car-outline' },
          ]}
        />
      </Card>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppText variant="label">Paid for both rides</AppText>
          <PriceTag amount={formatINR(previewTotalPaise(j))} large />
        </View>
      </Card>
    </Screen>
  );
}
