/// <reference path="./assets.d.ts" />
/**
 * The journey line (D92): every ride is drawn as stops on one teal rail, on
 * the rides list, the seat screen, the booking, the confirmation and while
 * tracking. A connected journey (Phase 9) is the same rail with more legs and
 * transfer points. Also the trip's progress, vehicle thumbnails and the hero.
 */
import { Image, type ImageSourcePropType, StyleSheet, Text, View } from 'react-native';
import heroPlaceholder from '../assets/placeholder-hero.jpg';
import carPlaceholder from '../assets/placeholder-car.jpg';
import vanPlaceholder from '../assets/placeholder-van.jpg';
import { AppText, Icon, type IconName } from './components.tsx';
import { colors, radius, size, spacing, type } from './theme.ts';

export interface JourneyStop {
  /** "05:20", or "" when the time is not known. */
  time: string;
  place: string;
  /** A second line: "Get on", the city, or a transfer's wait. */
  detail?: string;
  /** A change of vehicle (Phase 9): drawn as a clock on the rail. */
  transfer?: boolean;
}

export interface JourneyLeg {
  /** The vehicle and how long: "Toyota Innova · 5 h 40 min". */
  label: string;
  /** Right-aligned, such as the leg's price. */
  aside?: string;
  icon?: IconName;
}

/**
 * Stops down a teal rail, times on the left. `legs[i]` sits between stop i
 * and stop i + 1. The rail is drawn, not announced: screen readers hear each
 * stop as "05:20, Haldwani Bus Stand, get on".
 */
export function JourneyLine({ stops, legs = [] }: { stops: readonly JourneyStop[]; legs?: readonly JourneyLeg[] }) {
  return (
    <View>
      {stops.map((stop, i) => {
        const first = i === 0;
        const last = i === stops.length - 1;
        const leg = legs[i];
        return (
          <View key={`${stop.place}-${i}`}>
            <View style={styles.stopRow} accessible accessibilityLabel={[stop.time, stop.place, stop.detail].filter(Boolean).join(', ')}>
              <Text style={[type.label, styles.time, { color: colors.text }]}>{stop.time}</Text>
              <View style={styles.railCol}>
                <View style={[styles.railPiece, first && styles.railHidden]} />
                {stop.transfer ? (
                  <View style={styles.transferDot}>
                    <Icon name="time-outline" size="sm" color={colors.accentInk} />
                  </View>
                ) : (
                  <View style={[styles.dot, last && styles.dotEnd]} />
                )}
                <View style={[styles.railPiece, last && styles.railHidden]} />
              </View>
              <View style={styles.stopText}>
                <AppText variant="label">{stop.place}</AppText>
                {stop.detail !== undefined && (
                  <AppText variant="caption" tone="muted">
                    {stop.detail}
                  </AppText>
                )}
              </View>
            </View>
            {!last && leg !== undefined && (
              <View style={styles.legRow}>
                <View style={styles.time} />
                <View style={styles.railCol}>
                  <View style={[styles.railPiece, styles.railFull]} />
                </View>
                <View style={styles.legBox}>
                  {leg.icon !== undefined && <Icon name={leg.icon} size="sm" color={colors.textSecondary} />}
                  <View style={styles.fill}>
                    <AppText variant="caption" tone="secondary">
                      {leg.label}
                    </AppText>
                  </View>
                  {leg.aside !== undefined && (
                    <AppText variant="caption" tone="secondary">
                      {leg.aside}
                    </AppText>
                  )}
                </View>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

/** The short form for a card: "05:20 ●——— 5 h 40 min ———○ 11:00", places underneath. */
export function JourneyStrip({ from, to, duration }: { from: JourneyStop; to: JourneyStop; duration: string }) {
  return (
    <View accessible accessibilityLabel={`${from.time} ${from.place} to ${to.time} ${to.place}, ${duration}`}>
      <View style={styles.stripRow}>
        <Text style={[type.heading, { color: colors.text }]}>{from.time}</Text>
        <View style={styles.dot} />
        <View style={styles.stripRail} />
        <Text style={[type.caption, { color: colors.textMuted }]}>{duration}</Text>
        <View style={styles.stripRail} />
        <View style={[styles.dot, styles.dotEnd]} />
        <Text style={[type.heading, { color: colors.text }]}>{to.time}</Text>
      </View>
      <View style={styles.stripPlaces}>
        <View style={styles.fill}>
          <AppText variant="small" tone="secondary" numberOfLines={2}>
            {from.place}
          </AppText>
        </View>
        <View style={[styles.fill, styles.alignEnd]}>
          <AppText variant="small" tone="secondary" numberOfLines={2}>
            {to.place}
          </AppText>
        </View>
      </View>
    </View>
  );
}

/** Where a trip is: three steps, filled up to the current one. */
export function StepProgress({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <View
      style={styles.progress}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: steps.length - 1, now: Math.max(0, current), text: current < 0 ? 'Not started' : steps[current] }}
    >
      <View style={styles.progressTrack}>
        {steps.map((label, i) => (
          <View key={label} style={styles.progressStep}>
            <View style={styles.progressLineRow}>
              <View style={[styles.progressLine, i === 0 && styles.railHidden, i <= current && styles.progressLineDone]} />
              <View style={[styles.progressDot, i <= current && styles.progressDotDone, i === current && styles.progressDotNow]} />
              <View style={[styles.progressLine, i === steps.length - 1 && styles.railHidden, i < current && styles.progressLineDone]} />
            </View>
            <Text style={[i === current ? type.label : type.caption, styles.center, { color: i <= current ? colors.text : colors.textMuted }]}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export type VehicleKind = 'car' | 'van';

const VEHICLE_IMAGE: Record<VehicleKind, ImageSourcePropType> = { car: carPlaceholder, van: vanPlaceholder };

/**
 * A picture of the kind of vehicle. These are placeholders from the design
 * mockup, not the driver's car (listed for replacement in design/README.md).
 */
export function VehicleThumb({ kind = 'car', large = false }: { kind?: VehicleKind; large?: boolean }) {
  const w = large ? 132 : size.thumb.width;
  const h = large ? 84 : size.thumb.height;
  return (
    <View style={[styles.thumb, { width: w, height: h }]} accessibilityElementsHidden importantForAccessibility="no">
      <Image source={VEHICLE_IMAGE[kind]} style={{ width: w, height: h }} resizeMode="contain" />
    </View>
  );
}

/** The road picture at the top of Home (a placeholder from the mockup; replace before launch). */
export function HeroImage({ height }: { height: number }) {
  return <Image source={heroPlaceholder} style={{ width: '100%', height }} resizeMode="cover" accessibilityIgnoresInvertColors />;
}

const DOT = 12;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  alignEnd: { alignItems: 'flex-end' },
  stopRow: { flexDirection: 'row', alignItems: 'stretch', minHeight: 48 },
  time: { width: 52, paddingTop: 12, fontVariant: ['tabular-nums'] },
  railCol: { width: 24, alignItems: 'center' },
  railPiece: { flex: 1, width: 2, backgroundColor: colors.accent },
  railFull: { flex: 1 },
  railHidden: { backgroundColor: 'transparent' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: colors.accent },
  dotEnd: { backgroundColor: colors.card, borderWidth: 2.5, borderColor: colors.accent },
  transferDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.soft,
    borderWidth: 1.5,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopText: { flex: 1, paddingLeft: spacing.sm, paddingVertical: 10, gap: 2 },
  legRow: { flexDirection: 'row', minHeight: 40 },
  legBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginLeft: spacing.sm,
    marginVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.soft,
  },
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stripRail: { flex: 1, height: 2, backgroundColor: colors.accent },
  stripPlaces: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.xs },
  progress: { paddingVertical: spacing.xs },
  progressTrack: { flexDirection: 'row' },
  progressStep: { flex: 1, gap: spacing.xs },
  progressLineRow: { flexDirection: 'row', alignItems: 'center' },
  progressLine: { flex: 1, height: 3, backgroundColor: colors.border },
  progressLineDone: { backgroundColor: colors.accent },
  progressDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.border },
  progressDotDone: { backgroundColor: colors.accent },
  progressDotNow: { width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: colors.soft },
  // The placeholder photos' own light grey, so the picture sits flush in its tile.
  thumb: { borderRadius: radius.md, backgroundColor: '#F9F9F9', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
