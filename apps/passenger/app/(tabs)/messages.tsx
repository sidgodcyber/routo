import { AppText, Card, Icon, Screen, colors } from '@routo/ui';
import { View } from 'react-native';

/** A placeholder: in-app chat is out of scope for the MVP. */
export default function Messages() {
  return (
    <Screen>
      <AppText variant="title">Messages</AppText>
      <Card soft>
        <View style={{ alignItems: 'flex-start', gap: 12 }}>
          <Icon name="chatbubbles-outline" size="lg" color={colors.accentInk} />
          <AppText variant="heading">Messages are not available yet</AppText>
          <AppText tone="secondary">Your booking has everything you need: the car, the driver, the pickup point and the time.</AppText>
        </View>
      </Card>
    </Screen>
  );
}
