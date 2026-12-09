import { AppText, Avatar, Card, Icon, Screen, colors } from '@routo/ui';
import { View } from 'react-native';
import { useDemo } from '../../lib/demo.tsx';

/** A placeholder: in-app chat is out of scope for the MVP. */
export default function Messages() {
  const { demoActive } = useDemo();
  return (
    <Screen>
      <AppText variant="title">Messages</AppText>
      {demoActive ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name="Amit Singh" />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="label">Amit Singh · Innova Crysta</AppText>
              <AppText variant="small" tone="secondary" numberOfLines={2}>
                Pickup is at Haldwani Bus Stand gate 2. Please reach 5 mins early.
              </AppText>
            </View>
            <AppText variant="caption" tone="muted">
              06:00
            </AppText>
          </View>
          <AppText variant="caption" tone="muted">
            Driver chat arrives in a future update. Call from Live tracking for urgent coordination.
          </AppText>
        </Card>
      ) : (
        <Card soft>
          <View style={{ alignItems: 'flex-start', gap: 12 }}>
            <Icon name="chatbubbles-outline" size="lg" color={colors.accentInk} />
            <AppText variant="heading">Messages are not available yet</AppText>
            <AppText tone="secondary">Your booking has everything you need: the car, the driver, the pickup point and the time.</AppText>
          </View>
        </Card>
      )}
    </Screen>
  );
}
