import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  type KeyboardTypeOptions,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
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
  autoCapitalize,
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
  autoCapitalize?: TextInputProps['autoCapitalize'];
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
          {...(autoCapitalize !== undefined && { autoCapitalize })}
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
  horizontal = false,
}: {
  label: string;
  options: readonly Choice<T>[];
  selected: T | undefined;
  onSelect: (value: T) => void;
  error?: string | undefined;
  /** One scrolling line instead of wrapping, for long lists such as days. */
  horizontal?: boolean;
}) {
  const chips = options.map((option) => {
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
  });
  return (
    <View style={styles.field}>
      <AppText variant="label">{label}</AppText>
      {horizontal ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsScroll}
          accessibilityRole="radiogroup"
          accessibilityLabel={label}
        >
          {chips}
        </ScrollView>
      ) : (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
          {chips}
        </View>
      )}
      {error !== undefined && (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      )}
    </View>
  );
}

/** Several options, any of which can be picked. */
export function MultiChoiceChips<T extends string>({
  label,
  options,
  selected,
  onToggle,
  error,
  hint,
}: {
  label: string;
  options: readonly Choice<T>[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  error?: string | undefined;
  hint?: string;
}) {
  return (
    <View style={styles.field}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.chips} accessibilityLabel={label}>
        {options.map((option) => {
          const isSelected = selected.includes(option.value);
          return (
            <Pressable
              key={option.value}
              onPress={() => onToggle(option.value)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isSelected }}
              accessibilityLabel={option.label}
              style={[styles.chip, isSelected && styles.chipSelected]}
            >
              <AppText variant="small" tone={isSelected ? 'accent' : 'default'}>
                {isSelected ? `✓ ${option.label}` : option.label}
              </AppText>
            </Pressable>
          );
        })}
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

export function SwitchRow({
  label,
  hint,
  value,
  onValueChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      style={styles.switchRow}
    >
      <View style={styles.fill}>
        <AppText variant="label">{label}</AppText>
        {hint !== undefined && (
          <AppText variant="small" tone="muted">
            {hint}
          </AppText>
        )}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ true: colors.accent, false: colors.border }}
        thumbColor={colors.card}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  );
}

export type BadgeTone = 'neutral' | 'waiting' | 'good' | 'bad';

const badgeColors: Record<BadgeTone, { background: string; text: string }> = {
  neutral: { background: colors.background, text: colors.textMuted },
  waiting: { background: colors.waitingSoft, text: colors.waiting },
  good: { background: colors.accentSoft, text: colors.primary },
  bad: { background: colors.dangerSoft, text: colors.danger },
};

/** A short status, such as "Approved" or "Waiting for review". */
export function StatusBadge({ label, tone }: { label: string; tone: BadgeTone }) {
  const c = badgeColors[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.background }]}>
      <Text style={[type.caption, styles.badgeText, { color: c.text }]}>{label}</Text>
    </View>
  );
}

/** A line in a card: a title, an optional detail, and something on the right such as a badge. Tappable when given onPress. */
export function ListRow({
  title,
  detail,
  right,
  onPress,
  accessibilityHint,
}: {
  title: string;
  detail?: string | undefined;
  right?: ReactNode;
  onPress?: () => void;
  accessibilityHint?: string;
}) {
  const content = (
    <>
      <View style={styles.fill}>
        <AppText variant="label">{title}</AppText>
        {detail !== undefined && (
          <AppText variant="small" tone="muted">
            {detail}
          </AppText>
        )}
      </View>
      {right}
      {onPress !== undefined && (
        <AppText tone="muted" variant="heading">
          ›
        </AppText>
      )}
    </>
  );
  if (onPress === undefined) return <View style={styles.listRow}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      {...(accessibilityHint !== undefined && { accessibilityHint })}
      style={({ pressed }) => [styles.listRow, pressed && styles.listRowPressed]}
    >
      {content}
    </Pressable>
  );
}

/** A label and a value on one line, for small tables such as seat prices. */
export function ValueRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.valueRow}>
      <AppText variant={strong ? 'label' : 'small'} tone={strong ? 'default' : 'muted'}>
        {label}
      </AppText>
      <AppText variant={strong ? 'label' : 'small'}>{value}</AppText>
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
  chipsScroll: { gap: spacing.sm, paddingRight: spacing.lg },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: MIN_TOUCH },
  badge: { borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2, alignSelf: 'flex-start' },
  badgeText: { fontWeight: '600' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: MIN_TOUCH, paddingVertical: spacing.sm },
  listRowPressed: { opacity: 0.6 },
  valueRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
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
