import { AppText, Card, Icon, Screen, colors } from '@routo/ui';
import { View } from 'react-native';

/** A placeholder until Phase 8's payouts. */
export default function Earnings() {
  return (
    <Screen>
      <AppText variant="title">Earnings</AppText>
      <Card soft>
        <View style={{ alignItems: 'flex-start', gap: 12 }}>
          <Icon name="wallet-outline" size="lg" color={colors.accentInk} />
          <AppText variant="heading">Coming with weekly payouts</AppText>
          <AppText tone="secondary">Your fares, the commission and each weekly payout will appear here.</AppText>
        </View>
      </Card>
    </Screen>
  );
}
