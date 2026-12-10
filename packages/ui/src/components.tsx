/// <reference path="./assets.d.ts" />
import Ionicons from '@expo/vector-icons/Ionicons';
import { type ComponentProps, type ReactNode, useRef } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { ratingSummary, starWord } from '@routo/shared';
import { SafeAreaView } from 'react-native-safe-area-context';
import MARK from '../assets/mark.png';
import WORDMARK from '../assets/wordmark.png';
import { KeyboardAwareScroll, type ViewHandle, useKeyboardOverlap, useRevealOnFocus } from './keyboard.tsx';
import { MIN_TOUCH, type TypeVariant, colors, radius, size, spacing, type } from './theme.ts';

// ---------------------------------------------------------------------------
// Text and icons
// ---------------------------------------------------------------------------

export type Tone = 'default' | 'secondary' | 'muted' | 'danger' | 'onPrimary' | 'accent';

const toneColor: Record<Tone, string> = {
  default: colors.text,
  secondary: colors.textSecondary,
  muted: colors.textMuted,
  danger: colors.danger,
  onPrimary: colors.onPrimary,
  accent: colors.accentInk,
};

export function AppText({
  variant = 'body',
  tone = 'default',
  children,
  center = false,
  numberOfLines,
}: {
  variant?: TypeVariant;
  tone?: Tone;
  children: ReactNode;
  center?: boolean;
  numberOfLines?: number;
}) {
  return (
    <Text
      style={[type[variant], { color: toneColor[tone] }, center && styles.center]}
      accessibilityRole={variant === 'title' || variant === 'heading' || variant === 'display' ? 'header' : 'text'}
      {...(numberOfLines !== undefined && { numberOfLines })}
    >
      {children}
    </Text>
  );
}

type IoniconName = ComponentProps<typeof Ionicons>['name'];

/** One line icon set (D90): Ionicons' outline icons, plus the few plain glyphs that have no outline form. */
export type IconName =
  | Extract<IoniconName, `${string}-outline`>
  | 'chevron-forward'
  | 'chevron-back'
  | 'chevron-down'
  | 'arrow-forward'
  | 'swap-vertical'
  | 'add'
  | 'remove'
  | 'close'
  | 'checkmark'
  /** A chosen star in a rating; the outline star is the empty one. */
  | 'star';

export function Icon({ name, size: s = 'md', color = colors.textMuted }: { name: IconName; size?: keyof typeof size.icon; color?: string }) {
  return <Ionicons name={name} size={size.icon[s]} color={color} accessibilityElementsHidden importantForAccessibility="no" />;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/**
 * A whole screen: safe areas, the white ground, and scrolling. When the
 * keyboard is up the screen gives back the room it covers, so the `footer`
 * (a BottomBar with the screen's one action) rides above the keyboard, and a
 * focused TextField scrolls into view (keyboard.tsx).
 */
export function Screen({
  children,
  scroll = true,
  footer,
  padded = true,
}: {
  children: ReactNode;
  scroll?: boolean;
  footer?: ReactNode;
  /** False for screens that run a picture to the edges, such as Home. */
  padded?: boolean;
}) {
  const content = padded ? styles.screenContent : styles.screenFlush;
  const body = useRef<ViewHandle>(null);
  const overlap = useKeyboardOverlap(body);
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View ref={body} collapsable={false} style={[styles.fill, { paddingBottom: overlap }]}>
        {scroll ? (
          <KeyboardAwareScroll contentStyle={content}>{children}</KeyboardAwareScroll>
        ) : (
          <View style={[content, styles.fill]}>{children}</View>
        )}
        {footer}
      </View>
    </SafeAreaView>
  );
}

/** A white surface with a 1px edge and no shadow. `soft` gives the Mist tone instead. */
export function Card({ children, soft = false, flush = false }: { children: ReactNode; soft?: boolean; flush?: boolean }) {
  return <View style={[styles.card, soft && styles.cardSoft, flush && styles.cardFlush]}>{children}</View>;
}

export function Stack({ gap = 'md', children }: { gap?: keyof typeof spacing; children: ReactNode }) {
  return <View style={{ gap: spacing[gap] }}>{children}</View>;
}

export function Inline({ gap = 'sm', children, between = false }: { gap?: keyof typeof spacing; children: ReactNode; between?: boolean }) {
  return <View style={[styles.inline, { gap: spacing[gap] }, between && styles.between]}>{children}</View>;
}

/** A section's heading, with an optional action on the right. */
export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={[styles.inline, styles.between]}>
      <AppText variant="heading">{title}</AppText>
      {action}
    </View>
  );
}

/** The sticky bar at the foot of a screen: what is chosen, and the one action. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView edges={['bottom']} style={styles.bottomBar}>
      <View style={styles.bottomBarInner}>{children}</View>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'primary',
  busy = false,
  disabled = false,
  icon,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  busy?: boolean;
  disabled?: boolean;
  /** A trailing icon, such as an arrow on the screen's main action. */
  icon?: IconName;
  /** A shorter button for inside cards. */
  compact?: boolean;
}) {
  const inactive = disabled || busy;
  const filled = variant === 'primary' || variant === 'danger';
  const ink = filled ? colors.onPrimary : variant === 'secondary' ? colors.primary : colors.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'primary' && pressed && styles.buttonPrimaryPressed,
        variant === 'danger' && styles.buttonDanger,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'quiet' && styles.buttonQuiet,
        pressed && !filled && styles.pressedSoft,
        inactive && styles.buttonInactive,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <View style={styles.inline}>
          <Text style={[type.label, { color: ink }]}>{label}</Text>
          {icon !== undefined && <Icon name={icon} size="sm" color={ink} />}
        </View>
      )}
    </Pressable>
  );
}

/** A round button that shows only an icon; `label` is what screen readers say. */
export function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressedSoft]}
    >
      <Icon name={icon} color={colors.primary} />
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
  multiline = false,
  trailing,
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
  multiline?: boolean;
  /** Something at the end of the box, such as DateField's calendar button. */
  trailing?: ReactNode;
}) {
  const wrapper = useRef<ViewHandle>(null);
  const reveal = useRevealOnFocus();
  return (
    <View ref={wrapper} collapsable={false} style={styles.field}>
      <AppText variant="label">{label}</AppText>
      <View style={[styles.inputRow, error !== undefined && styles.inputRowError, multiline && styles.inputRowMulti]}>
        {prefix !== undefined && (
          <View style={styles.prefix}>
            <AppText tone="secondary">{prefix}</AppText>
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
          multiline={multiline}
          autoFocus={autoFocus}
          onFocus={() => reveal(wrapper.current)}
          placeholderTextColor={colors.textMuted}
          style={[styles.input, large && styles.inputLarge, multiline && styles.inputMulti]}
        />
        {trailing}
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

/** One pill-shaped option. Selected: Mist with a Teal edge and Navy text (contrast, D90). */
export function Chip({
  label,
  selected,
  onPress,
  role = 'radio',
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  role?: 'radio' | 'checkbox' | 'button';
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={role === 'checkbox' ? { checked: selected } : { selected }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressedSoft]}
    >
      {selected && role === 'checkbox' && <Icon name="checkmark" size="sm" color={colors.primary} />}
      <Text style={[selected ? type.label : type.small, { color: selected ? colors.primary : colors.textSecondary }]}>{label}</Text>
    </Pressable>
  );
}

/** A short list of options, one of which can be picked. */
export function ChoiceChips<T extends string>({
  label,
  options,
  selected,
  onSelect,
  error,
  horizontal = false,
  hideLabel = false,
}: {
  label: string;
  options: readonly Choice<T>[];
  selected: T | undefined;
  onSelect: (value: T) => void;
  error?: string | undefined;
  /** One scrolling line instead of wrapping, for long lists such as days. */
  horizontal?: boolean;
  /** The label is still read by screen readers, but not shown, where the choices speak for themselves. */
  hideLabel?: boolean;
}) {
  const chips = options.map((option) => (
    <Chip key={option.value} label={option.label} selected={option.value === selected} onPress={() => onSelect(option.value)} />
  ));
  return (
    <View style={styles.field}>
      {!hideLabel && <AppText variant="label">{label}</AppText>}
      {horizontal ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipsScrollWrap}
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
        {options.map((option) => (
          <Chip key={option.value} label={option.label} selected={selected.includes(option.value)} onPress={() => onToggle(option.value)} role="checkbox" />
        ))}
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

// ---------------------------------------------------------------------------
// Status and data
// ---------------------------------------------------------------------------

export type BadgeTone = 'neutral' | 'waiting' | 'good' | 'bad';

/** Pale grounds with dark text; a dot tells the tones apart without new hues. */
const badgeColors: Record<BadgeTone, { background: string; text: string; dot: string; border?: string }> = {
  neutral: { background: colors.card, text: colors.textSecondary, dot: colors.textMuted, border: colors.border },
  waiting: { background: colors.soft, text: colors.primary, dot: colors.primary },
  good: { background: colors.soft, text: colors.accentInk, dot: colors.accent },
  bad: { background: colors.dangerSoft, text: colors.danger, dot: colors.danger },
};

/** A short status, such as "Approved" or "Waiting for review". */
export function StatusBadge({ label, tone }: { label: string; tone: BadgeTone }) {
  const c = badgeColors[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.background }, c.border !== undefined && { borderWidth: 1, borderColor: c.border }]}>
      <View style={[styles.badgeDot, { backgroundColor: c.dot }]} />
      <Text style={[type.caption, styles.badgeText, { color: c.text }]}>{label}</Text>
    </View>
  );
}

/** "₹650 /seat": the amount in Manrope with lined-up digits, the unit quieter. */
export function PriceTag({ amount, unit, large = false }: { amount: string; unit?: string; large?: boolean }) {
  return (
    <Text style={[type.price, large && styles.priceLarge, { color: colors.text }]}>
      {amount}
      {unit !== undefined && <Text style={[type.small, { color: colors.textMuted }]}>{` ${unit}`}</Text>}
    </Text>
  );
}

/** A person's initials in a Mist circle: no photo is shown of anyone (D93). */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?';
  const d = large ? 64 : size.avatar;
  return (
    <View style={[styles.avatar, { width: d, height: d, borderRadius: d / 2 }]} accessibilityElementsHidden importantForAccessibility="no">
      <Text style={[large ? type.title : type.heading, { color: colors.primary }]}>{initials}</Text>
    </View>
  );
}

/** Only KYC-approved drivers can list trips, so every listed driver carries this, truthfully. */
export function VerifiedBadge() {
  return (
    <View style={styles.inline}>
      <Icon name="shield-checkmark-outline" size="sm" color={colors.accent} />
      <AppText variant="caption" tone="secondary">
        Verified driver
      </AppText>
    </View>
  );
}

/** A driver's average once they have enough ratings (D101); until then it says so, instead of a made-up score. */
export function DriverRating({ rating, count, newLabel }: { rating: number | string | null; count: number; newLabel: string }) {
  const summary = ratingSummary(rating, count);
  return (
    <View style={styles.inline}>
      <Icon name={summary === null ? 'star-outline' : 'star'} size="sm" color={summary === null ? colors.textMuted : colors.accent} />
      <AppText variant="caption" tone={summary === null ? 'muted' : 'secondary'}>
        {summary ?? newLabel}
      </AppText>
    </View>
  );
}

/** Five stars to tap, each a full touch target, with the word for the choice under them (D101). */
export function StarPicker({ value, onChange, label }: { value: number; onChange: (stars: number) => void; label: string }) {
  return (
    <View style={styles.stack} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            onPress={() => onChange(n)}
            accessibilityRole="radio"
            accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}, ${starWord(n)}`}
            accessibilityState={{ checked: value === n }}
            style={({ pressed }) => [styles.star, pressed && styles.pressedSoft]}
          >
            <Icon name={n <= value ? 'star' : 'star-outline'} size="lg" color={n <= value ? colors.accent : colors.textMuted} />
          </Pressable>
        ))}
      </View>
      <AppText variant="small" tone="secondary">
        {value === 0 ? 'Tap a star' : starWord(value)}
      </AppText>
    </View>
  );
}

/** Stars already given, read-only: "★★★★☆ Good". */
export function StarsGiven({ stars }: { stars: number }) {
  return (
    <View style={styles.inline} accessible accessibilityLabel={`${stars} ${stars === 1 ? 'star' : 'stars'}, ${starWord(stars)}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name={n <= stars ? 'star' : 'star-outline'} size="sm" color={n <= stars ? colors.accent : colors.textMuted} />
      ))}
      <AppText variant="caption" tone="secondary">
        {starWord(stars)}
      </AppText>
    </View>
  );
}

/** A line in a card: an optional icon, a title, an optional detail, and something on the right. Tappable when given onPress. */
export function ListRow({
  title,
  detail,
  right,
  icon,
  onPress,
  accessibilityHint,
}: {
  title: string;
  detail?: string | undefined;
  right?: ReactNode;
  icon?: IconName;
  onPress?: () => void;
  accessibilityHint?: string;
}) {
  const content = (
    <>
      {icon !== undefined && <Icon name={icon} color={colors.textSecondary} />}
      <View style={styles.fill}>
        <AppText variant="label">{title}</AppText>
        {detail !== undefined && (
          <AppText variant="small" tone="muted">
            {detail}
          </AppText>
        )}
      </View>
      {right}
      {onPress !== undefined && <Icon name="chevron-forward" size="sm" />}
    </>
  );
  if (onPress === undefined) return <View style={styles.listRow}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      {...(accessibilityHint !== undefined && { accessibilityHint })}
      style={({ pressed }) => [styles.listRow, pressed && styles.pressedSoft]}
    >
      {content}
    </Pressable>
  );
}

/** A label and a value on one line, for small tables such as seat prices. */
export function ValueRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.valueRow}>
      <View style={styles.fill}>
        <AppText variant={strong ? 'label' : 'small'} tone={strong ? 'default' : 'secondary'}>
          {label}
        </AppText>
      </View>
      <Text style={[strong ? type.price : type.small, styles.tabular, { color: colors.text }, strong && styles.priceRow]}>{value}</Text>
    </View>
  );
}

/** A problem worth stopping for, read out by screen readers when it appears. */
export function ErrorBanner({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name="alert-circle-outline" size="sm" color={colors.danger} />
      <View style={styles.fill}>
        <AppText variant="small" tone="danger">
          {message}
        </AppText>
      </View>
    </View>
  );
}

/** Information that matters but is not a problem: Mist, with an icon. */
export function Notice({ children, icon = 'information-circle-outline' }: { children: ReactNode; icon?: IconName }) {
  return (
    <View style={styles.notice}>
      <Icon name={icon} size="sm" color={colors.accentInk} />
      <View style={styles.fill}>{typeof children === 'string' ? <AppText variant="small" tone="secondary">{children}</AppText> : children}</View>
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

// ---------------------------------------------------------------------------
// Brand
// ---------------------------------------------------------------------------

/** The wordmark file's width over its height. */
const WORDMARK_RATIO = 900 / 232;

/** The Doorway mark (the loop and pin on Navy). */
export function BrandMark({ size: s = 40 }: { size?: number }) {
  return <Image source={MARK} style={{ width: s, height: s, borderRadius: s * 0.22 }} accessibilityIgnoresInvertColors />;
}

/** The wordmark; `label` adds a word after it, such as "Partner". `name` is what screen readers say. */
export function Wordmark({ height = 32, label, name }: { height?: number; label?: string; name: string }) {
  return (
    <View style={styles.inline} accessible accessibilityRole="header" accessibilityLabel={label === undefined ? name : `${name} ${label}`}>
      <Image source={WORDMARK} style={{ width: height * WORDMARK_RATIO, height }} resizeMode="contain" />
      {label !== undefined && (
        <View style={styles.partnerTag}>
          <Text style={[type.label, { color: colors.onPrimary }]}>{label}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  fill: { flex: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  stack: { gap: spacing.sm },
  stars: { flexDirection: 'row', gap: spacing.xs },
  star: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  between: { justifyContent: 'space-between' },
  tabular: { fontVariant: ['tabular-nums'] },
  screen: { flex: 1, backgroundColor: colors.background },
  screenContent: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
  screenFlush: { gap: spacing.lg, paddingBottom: spacing.xxl },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardSoft: { backgroundColor: colors.soft, borderColor: colors.soft },
  cardFlush: { padding: 0, overflow: 'hidden' },
  bottomBar: { backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
  bottomBarInner: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.sm },
  button: {
    minHeight: size.button,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  buttonCompact: { minHeight: 44, paddingHorizontal: spacing.lg },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonPrimaryPressed: { backgroundColor: colors.primaryPressed },
  buttonDanger: { backgroundColor: colors.danger },
  buttonSecondary: { backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.primary },
  buttonQuiet: { backgroundColor: 'transparent' },
  buttonInactive: { opacity: 0.45 },
  pressedSoft: { opacity: 0.6 },
  iconButton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  field: { gap: spacing.sm },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: size.input,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  inputRowMulti: { alignItems: 'flex-start', minHeight: 96 },
  inputRowError: { borderColor: colors.danger },
  prefix: { paddingLeft: spacing.md },
  input: { flex: 1, paddingHorizontal: spacing.md, ...type.body, color: colors.text },
  inputMulti: { paddingVertical: spacing.md, textAlignVertical: 'top' },
  inputLarge: { fontSize: 24, letterSpacing: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chipsScrollWrap: { flexGrow: 0, flexShrink: 0 },
  chipsScroll: { gap: spacing.sm, paddingRight: spacing.lg, alignItems: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: MIN_TOUCH + 4 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontFamily: type.label.fontFamily },
  priceLarge: { fontSize: 26, lineHeight: 32 },
  priceRow: { fontSize: 18, lineHeight: 24 },
  avatar: { backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    height: size.chip,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  chipSelected: { borderColor: colors.accent, borderWidth: 1.5, backgroundColor: colors.soft },
  banner: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: spacing.md },
  notice: { flexDirection: 'row', gap: spacing.sm, backgroundColor: colors.soft, borderRadius: radius.md, padding: spacing.md },
  row: { gap: 2 },
  partnerTag: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 2, marginLeft: spacing.xs },
});
