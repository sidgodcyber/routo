import { Icon, type IconName, colors, fontFamily, size } from '@routo/ui';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

const icon =
  (name: IconName) =>
  ({ color }: { color: ColorValue }) => <Icon name={name} size="lg" color={typeof color === 'string' ? color : colors.textMuted} />;

/** The partner app's tabs: Trips, Earnings, Profile (D45). No Messages tab for now. */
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
      <Tabs.Screen name="index" options={{ title: 'Trips', tabBarIcon: icon('car-outline') }} />
      <Tabs.Screen name="earnings" options={{ title: 'Earnings', tabBarIcon: icon('wallet-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
    </Tabs>
  );
}
