import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, spacing } from '@routo/ui';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export function ScreenHeader({
  title,
  onBack,
  right,
  transparent = false,
  align = 'left',
}: {
  title: string;
  onBack?: () => void;
  right?: ReactNode;
  transparent?: boolean;
  align?: 'left' | 'center';
}) {
  const router = useRouter();
  return (
    <View style={[styles.bar, transparent && styles.transparent]}>
      <Pressable
        onPress={onBack ?? (() => router.back())}
        accessibilityRole="button"
        accessibilityLabel="Go back"
        hitSlop={10}
        style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
      >
        <Ionicons name="arrow-back" size={20} color={colors.text} />
      </Pressable>
      <Text style={[styles.title, align === 'center' && styles.titleCenter]} numberOfLines={1}>
        {title}
      </Text>
      {right !== undefined ? <View style={styles.rightSlot}>{right}</View> : align === 'center' ? <View style={styles.rightSlot} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    backgroundColor: 'transparent',
  },
  transparent: {
    backgroundColor: 'transparent',
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EDF1EF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
  title: {
    flex: 1,
    textAlign: 'left',
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginLeft: 12,
  },
  titleCenter: {
    textAlign: 'center',
    marginLeft: 0,
    marginHorizontal: spacing.sm,
  },
  rightSlot: {
    minWidth: 36,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
});
