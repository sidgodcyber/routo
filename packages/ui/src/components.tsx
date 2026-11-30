import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  type KeyboardTypeOptions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MIN_TOUCH, type TypeVariant, colors, radius, spacing, type } from './theme.ts';

type Tone = 'default' | 'muted' | 'danger' | 'onPrimary' | 'accent';

const toneColor: Record<Tone, string> = {
  default: colors.text,
  muted: colors.textMuted,
  danger: colors.danger,
  onPrimary: colors.onPrimary,
  accent: colors.primary,
};

export function AppText({
  variant = 'body',
  tone = 'default',
  children,
  center = false,
}: {
  variant?: TypeVariant;
  tone?: Tone;
  children: ReactNode;
  center?: boolean;
}) {
  return (
    <Text
      style={[type[variant], { color: toneColor[tone] }, center && styles.center]}
      accessibilityRole={variant === 'title' || variant === 'heading' ? 'header' : 'text'}
    >
      {children}
    </Text>
  );
}

/** A whole screen: safe areas, the grey background, and scrolling when the keyboard is up. */
export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.screenContent} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.screenContent, styles.fill]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

export function Stack({ gap = 'md', children }: { gap?: keyof typeof spacing; children: ReactNode }) {
  return <View style={{ gap: spacing[gap] }}>{children}</View>;
}

type ButtonVariant = 'primary' | 'secondary' | 'quiet';

export function Button({
  label,
  onPress,
  variant = 'primary',
  busy = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  busy?: boolean;
  disabled?: boolean;
}) {
  const inactive = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'primary' && pressed && styles.buttonPrimaryPressed,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'quiet' && styles.buttonQuiet,
        inactive && styles.buttonInactive,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'primary' ? colors.onPrimary : colors.primary} />
      ) : (
        <AppText variant="label" tone={variant === 'primary' ? 'onPrimary' : 'accent'}>
          {label}
        </AppText>
      )}
    </Pressable>
  );
}

export function TextField({
  label,
  value,
  onChangeText,
  error,
  hint,
  prefix,
  keyboardType = 'default',
  maxLength,
  autoFocus = false,
  autoComplete,
  textContentType,
  placeholder,
  large = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string | undefined;
  hint?: string;
  prefix?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  autoFocus?: boolean;
  autoComplete?: TextInputProps['autoComplete'];
  textContentType?: TextInputProps['textContentType'];
  placeholder?: string;
  /** Larger, spaced digits, for one-time codes. */
  large?: boolean;
}) {
  return (
    <View style={styles.field}>
      <AppText variant="label">{label}</AppText>
      <View style={[styles.inputRow, error !== undefined && styles.inputRowError]}>
        {prefix !== undefined && (
          <View style={styles.prefix}>
            <AppText tone="muted">{prefix}</AppText>
          </View>
        )}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          accessibilityLabel={label}
          accessibilityHint={hint}
          keyboardType={keyboardType}
          {...(maxLength !== undefined && { maxLength })}
          {...(autoComplete !== undefined && { autoComplete })}
          {...(textContentType !== undefined && { textContentType })}
          {...(placeholder !== undefined && { placeholder })}
          autoFocus={autoFocus}
          placeholderTextColor={colors.textMuted}
          style={[styles.input, large && styles.inputLarge]}
        />
      </View>
      {error !== undefined ? (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      ) : (
        hint !== undefined && (
          <AppText variant="small" tone="muted">
            {hint}
          </AppText>
        )
      )}
    </View>
  );
}

export interface Choice<T extends string> {
  value: T;
  label: string;
}

/** A short list of options, one of which can be picked. */
export function ChoiceChips<T extends string>({
  label,
  options,
  selected,
  onSelect,
  error,
}: {
  label: string;
  options: readonly Choice<T>[];
  selected: T | undefined;
  onSelect: (value: T) => void;
  error?: string | undefined;
}) {
  return (
    <View style={styles.field}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => {
          const isSelected = option.value === selected;
          return (
            <Pressable
              key={option.value}
              onPress={() => onSelect(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={option.label}
              style={[styles.chip, isSelected && styles.chipSelected]}
            >
              <AppText variant="small" tone={isSelected ? 'accent' : 'default'}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {error !== undefined && (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      )}
    </View>
  );
}

/** A problem worth stopping for, read out by screen readers when it appears. */
export function ErrorBanner({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <AppText variant="small" tone="danger">
        {message}
      </AppText>
    </View>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="small" tone="muted">
        {label}
      </AppText>
      <AppText>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  fill: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background },
  screenContent: { padding: spacing.lg, gap: spacing.lg, flexGrow: 1 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  button: {
    minHeight: MIN_TOUCH,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonPrimaryPressed: { backgroundColor: colors.primaryPressed },
  buttonSecondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.primary },
  buttonQuiet: { backgroundColor: 'transparent' },
  buttonInactive: { opacity: 0.5 },
  field: { gap: spacing.xs },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  inputRowError: { borderColor: colors.danger },
  prefix: { paddingLeft: spacing.md },
  input: { flex: 1, paddingHorizontal: spacing.md, fontSize: type.body.fontSize, color: colors.text },
  inputLarge: { fontSize: 24, letterSpacing: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  chipSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  banner: { backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  row: { gap: 2 },
});
