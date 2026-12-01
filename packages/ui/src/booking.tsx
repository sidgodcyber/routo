/**
 * Pieces of Routo's search and booking screens: the seat map (a top-down view
 * of the vehicle, from the brief), a passenger count stepper and a place
 * picker. Like the rest of packages/ui they take data and callbacks as props
 * and call no server.
 */
import { type MapSeat, type SeatCell, canChoose, nextToDriver, seatDescription, seatGrid } from '@routo/shared';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Button } from './components.tsx';
import { MIN_TOUCH, colors, radius, spacing, type } from './theme.ts';

// ---------------------------------------------------------------------------
// Seat map
// ---------------------------------------------------------------------------

const SEAT_SIZE = 76;

export function SeatMap({
  seats,
  chosen,
  onTapSeat,
  formatPrice,
  readOnly = false,
}: {
  seats: readonly MapSeat[];
  chosen: readonly string[];
  onTapSeat: (seat: MapSeat) => void;
  formatPrice: (paise: number) => string;
  /** Shown but not choosable, such as on the driver's own trip. */
  readOnly?: boolean;
}) {
  const grid = seatGrid(seats);
  return (
    <View style={styles.mapWrap}>
      <View style={styles.vehicle} accessibilityLabel="Seat map, front of the vehicle at the top">
        <View style={styles.windscreen}>
          <Text style={[type.caption, styles.windscreenText]}>Front</Text>
        </View>
        {grid.map((row, r) => (
          <View key={r} style={styles.seatRow}>
            {row.map((cell, c) => (
              <Cell
                key={c}
                cell={cell}
                chosen={cell.kind === 'seat' && chosen.includes(cell.seat.seat_id)}
                onTapSeat={onTapSeat}
                formatPrice={formatPrice}
                readOnly={readOnly}
              />
            ))}
          </View>
        ))}
      </View>
      <SeatLegend />
    </View>
  );
}

function Cell({
  cell,
  chosen,
  onTapSeat,
  formatPrice,
  readOnly,
}: {
  cell: SeatCell;
  chosen: boolean;
  onTapSeat: (seat: MapSeat) => void;
  formatPrice: (paise: number) => string;
  readOnly: boolean;
}) {
  if (cell.kind === 'empty') return <View style={styles.seatSpace} />;
  if (cell.kind === 'driver') {
    return (
      <View style={[styles.seat, styles.seatDriver]} accessibilityLabel="Driver's seat">
        <Text style={[type.label, styles.textOnDark]}>Driver</Text>
      </View>
    );
  }
  const { seat } = cell;
  const open = canChoose(seat);
  const price = formatPrice(seat.price_paise);
  return (
    <Pressable
      onPress={() => onTapSeat(seat)}
      disabled={readOnly}
      accessibilityRole="button"
      accessibilityState={{ selected: chosen, disabled: !open || readOnly }}
      accessibilityLabel={seatDescription(seat, chosen, price)}
      style={({ pressed }) => [
        styles.seat,
        open ? styles.seatFree : styles.seatTaken,
        seat.women_only && open && !chosen && styles.seatWomen,
        chosen && styles.seatChosen,
        pressed && open && styles.seatPressed,
      ]}
    >
      <Text style={[type.label, { color: chosen ? colors.onPrimary : open ? colors.text : colors.textMuted }]}>{seat.seat_code}</Text>
      <Text style={[type.caption, { color: chosen ? colors.onPrimary : colors.textMuted }]}>
        {open ? price : seat.state === 'blocked' ? 'Not for sale' : 'Taken'}
      </Text>
      {nextToDriver(seat) && (
        <Text style={[type.caption, styles.center, { color: chosen ? colors.onPrimary : colors.textMuted }]}>Next to the driver</Text>
      )}
      {seat.women_only && open && (
        <Text style={[type.caption, styles.womenText, chosen && { color: colors.onPrimary }]}>Women</Text>
      )}
    </Pressable>
  );
}

function SeatLegend() {
  const item = (style: object, label: string) => (
    <View style={styles.legendItem}>
      <View style={[styles.legendSwatch, style]} />
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
    </View>
  );
  return (
    <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {item(styles.seatFree, 'Free')}
      {item(styles.seatChosen, 'Your choice')}
      {item(styles.seatTaken, 'Taken')}
      {item(styles.seatWomen, 'Women only')}
      {item(styles.seatDriver, 'Driver')}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Passenger count
// ---------------------------------------------------------------------------

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  unit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** Singular and plural, such as ['passenger', 'passengers']. */
  unit: readonly [string, string];
}) {
  const words = `${value} ${value === 1 ? unit[0] : unit[1]}`;
  return (
    <View style={styles.stepper}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.stepperRow} accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: words }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment' && value < max) onChange(value + 1);
          if (e.nativeEvent.actionName === 'decrement' && value > min) onChange(value - 1);
        }}
      >
        <StepButton label="−" hint={`One fewer ${unit[0]}`} disabled={value <= min} onPress={() => onChange(value - 1)} />
        <View style={styles.stepperValue}>
          <AppText variant="heading" center>
            {words}
          </AppText>
        </View>
        <StepButton label="+" hint={`One more ${unit[0]}`} disabled={value >= max} onPress={() => onChange(value + 1)} />
      </View>
    </View>
  );
}

function StepButton({ label, hint, disabled, onPress }: { label: string; hint: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={hint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.stepButton, disabled && styles.stepButtonDisabled, pressed && styles.seatPressed]}
    >
      <Text style={[type.heading, { color: disabled ? colors.textMuted : colors.primary }]}>{label}</Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Place picker
// ---------------------------------------------------------------------------

export interface PlaceChoice {
  key: string;
  label: string;
  detail: string;
}

/** A field that opens a full-screen list of places. */
export function PlacePicker({
  label,
  placeholder,
  options,
  selected,
  onSelect,
  error,
}: {
  label: string;
  placeholder: string;
  options: readonly PlaceChoice[];
  selected: PlaceChoice | undefined;
  onSelect: (key: string) => void;
  error?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <AppText variant="label">{label}</AppText>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
        accessibilityHint="Opens the list of places"
        style={({ pressed }) => [styles.pickerField, error !== undefined && styles.pickerFieldError, pressed && styles.seatPressed]}
      >
        <View style={styles.fill}>
          <AppText tone={selected === undefined ? 'muted' : 'default'}>{selected?.label ?? placeholder}</AppText>
          {selected !== undefined && (
            <AppText variant="caption" tone="muted">
              {selected.detail}
            </AppText>
          )}
        </View>
        <AppText tone="muted" variant="heading">
          ›
        </AppText>
      </Pressable>
      {error !== undefined && (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      )}
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <AppText variant="heading">{label}</AppText>
            <Button label="Close" variant="quiet" onPress={() => setOpen(false)} />
          </View>
          <FlatList
            data={options}
            keyExtractor={(o) => o.key}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            renderItem={({ item }) => {
              const isSelected = item.key === selected?.key;
              return (
                <Pressable
                  onPress={() => {
                    onSelect(item.key);
                    setOpen(false);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${item.label}, ${item.detail}`}
                  style={({ pressed }) => [styles.placeRow, isSelected && styles.placeRowSelected, pressed && styles.seatPressed]}
                >
                  <AppText variant="label">{item.label}</AppText>
                  <AppText variant="small" tone="muted">
                    {item.detail}
                  </AppText>
                </Pressable>
              );
            }}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  field: { gap: spacing.xs },
  mapWrap: { alignItems: 'center', gap: spacing.md },
  vehicle: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.md,
    borderRadius: 40,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  windscreen: {
    alignSelf: 'stretch',
    marginHorizontal: -spacing.lg,
    height: 32,
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  windscreenText: { color: colors.primary },
  seatRow: { flexDirection: 'row', gap: spacing.sm },
  seatSpace: { width: SEAT_SIZE, height: SEAT_SIZE },
  seat: {
    width: SEAT_SIZE,
    minHeight: SEAT_SIZE,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xs,
    borderWidth: 1.5,
  },
  seatFree: { backgroundColor: colors.card, borderColor: colors.accent },
  seatChosen: { backgroundColor: colors.accent, borderColor: colors.accent },
  seatTaken: { backgroundColor: colors.border, borderColor: colors.border },
  seatWomen: { backgroundColor: colors.womenSoft, borderColor: colors.women },
  seatDriver: { backgroundColor: colors.partnerSurface, borderColor: colors.partnerSurface },
  seatPressed: { opacity: 0.7 },
  textOnDark: { color: colors.onPrimary },
  center: { textAlign: 'center' },
  womenText: { color: colors.women, fontWeight: '600' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendSwatch: { width: 16, height: 16, borderRadius: 4, borderWidth: 1.5 },
  stepper: { gap: spacing.xs },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  stepperValue: { flex: 1 },
  stepButton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  stepButtonDisabled: { borderColor: colors.border },
  pickerField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  pickerFieldError: { borderColor: colors.danger },
  modal: { flex: 1, backgroundColor: colors.card },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  placeRow: { minHeight: MIN_TOUCH + 8, justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  placeRowSelected: { backgroundColor: colors.accentSoft },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: spacing.lg },
});
