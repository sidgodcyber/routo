import { Icon, type IconName, colors, fontFamily, size } from '@routo/ui';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

const icon =
  (name: IconName) =>
  ({ color }: { color: ColorValue }) => <Icon name={name} size="lg" color={typeof color === 'string' ? color : colors.textMuted} />;

/** Home, Bookings, Messages (a placeholder, as the brief asks) and Profile. */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accentInk,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border, height: size.tabBar + 8, paddingTop: 6 },
        tabBarLabelStyle: { fontFamily: fontFamily.bodyMedium, fontSize: 12 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="my-rides" options={{ title: 'Bookings', tabBarIcon: icon('ticket-outline') }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages', tabBarIcon: icon('chatbubble-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
    </Tabs>
  );
}
