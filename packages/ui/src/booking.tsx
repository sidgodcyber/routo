/**
 * Pieces of Doorway's search and booking screens: the seat map (a top-down
 * view of the vehicle, from the brief), a passenger count stepper and a place
 * picker. Like the rest of packages/ui they take data and callbacks as props
 * and call no server.
 */
import { type MapSeat, type SeatCell, canChoose, nextToDriver, seatDescription, seatGrid } from '@routo/shared';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Icon, type IconName, IconButton } from './components.tsx';
import { MIN_TOUCH, colors, radius, spacing, type } from './theme.ts';

// ---------------------------------------------------------------------------
// Seat map
// ---------------------------------------------------------------------------

const SEAT_W = 76;
const SEAT_H = 76;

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
  const anyWomen = seats.some((s) => s.women_only);
  return (
    <View style={styles.mapWrap}>
      <View style={styles.vehicle} accessibilityLabel="Seat map, front of the vehicle at the top">
        <View style={styles.windscreen}>
          <Text style={[type.caption, { color: colors.textSecondary }]}>Front</Text>
        </View>
        <View style={styles.cabin}>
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
      </View>
      <SeatLegend women={anyWomen} />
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
        <Icon name="person-outline" size="md" color={colors.onPrimary} />
        <Text style={[type.caption, { color: colors.onPrimary }]}>Driver</Text>
      </View>
    );
  }
  const { seat } = cell;
  const open = canChoose(seat);
  const price = formatPrice(seat.price_paise);
  const women = seat.women_only && open && !chosen;
  const ink = open ? colors.text : colors.textMuted;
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
        women && styles.seatWomen,
        chosen && styles.seatChosen,
        pressed && open && styles.pressed,
      ]}
    >
      <View style={styles.seatTop}>
        <Text style={[type.label, { color: ink }]}>{seat.seat_code}</Text>
        {chosen && <Icon name="checkmark" size="sm" color={colors.primary} />}
        {women && <Icon name="woman-outline" size="sm" color={colors.women} />}
      </View>
      <Text style={[type.caption, styles.tabular, { color: open ? colors.textSecondary : colors.textMuted }]}>
        {open ? price : seat.state === 'blocked' ? 'Not for sale' : 'Taken'}
      </Text>
      {nextToDriver(seat) && <Text style={[type.caption, styles.center, { color: colors.textMuted }]}>Next to the driver</Text>}
    </Pressable>
  );
}

function SeatLegend({ women }: { women: boolean }) {
  const item = (style: object, label: string, icon?: IconName) => (
    <View style={styles.legendItem}>
      <View style={[styles.legendSwatch, style]}>{icon !== undefined && <Icon name={icon} size="sm" color={colors.women} />}</View>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
    </View>
  );
  return (
    <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {item(styles.seatFree, 'Available')}
      {item(styles.seatChosen, 'Selected')}
      {item(styles.seatTaken, 'Taken')}
      {women && item(styles.seatWomen, 'Women only', 'woman-outline')}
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
    <View
      style={styles.stepperRow}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: words }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'increment' && value < max) onChange(value + 1);
        if (e.nativeEvent.actionName === 'decrement' && value > min) onChange(value - 1);
      }}
    >
      <Icon name="people-outline" color={colors.textSecondary} />
      <View style={styles.fill}>
        <AppText variant="caption" tone="muted">
          {label}
        </AppText>
        <AppText variant="label">{words}</AppText>
      </View>
      <StepButton icon="remove" hint={`One fewer ${unit[0]}`} disabled={value <= min} onPress={() => onChange(value - 1)} />
      <StepButton icon="add" hint={`One more ${unit[0]}`} disabled={value >= max} onPress={() => onChange(value + 1)} />
    </View>
  );
}

function StepButton({ icon, hint, disabled, onPress }: { icon: IconName; hint: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={hint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.stepButton, disabled && styles.stepButtonDisabled, pressed && styles.pressed]}
    >
      <Icon name={icon} color={disabled ? colors.textMuted : colors.primary} />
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

interface ListPickerProps {
  label: string;
  placeholder: string;
  options: readonly PlaceChoice[];
  selected: PlaceChoice | undefined;
  onSelect: (key: string) => void;
  error?: string | undefined;
  icon?: IconName;
}

/** A field that opens a full-screen list of places. */
export function PlacePicker(props: ListPickerProps) {
  return <ListPicker icon="location-outline" listHint="Opens the list of places" {...props} />;
}

/**
 * A field that opens a full-screen list to choose one item from, such as a
 * place or a vehicle model. `boxed` draws it like a TextField, for forms.
 */
export function ListPicker({
  label,
  placeholder,
  options,
  selected,
  onSelect,
  error,
  icon = 'list-outline',
  listHint = 'Opens the list',
  boxed = false,
}: ListPickerProps & { listHint?: string; boxed?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
        accessibilityHint={listHint}
        style={({ pressed }) => [
          styles.pickerField,
          boxed && styles.pickerBoxed,
          boxed && error !== undefined && styles.pickerBoxedError,
          pressed && styles.pressed,
        ]}
      >
        <Icon name={icon} color={error !== undefined ? colors.danger : colors.accentInk} />
        <View style={styles.fill}>
          <AppText variant="caption" tone="muted">
            {label}
          </AppText>
          <AppText variant="label" tone={selected === undefined ? 'muted' : 'default'} numberOfLines={1}>
            {selected?.label ?? placeholder}
          </AppText>
          {selected !== undefined && (
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {selected.detail}
            </AppText>
          )}
        </View>
        <Icon name="chevron-down" size="sm" />
      </Pressable>
      {error !== undefined && (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      )}
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <AppText variant="title">{label}</AppText>
            <IconButton icon="close" label="Close" onPress={() => setOpen(false)} />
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
                  style={({ pressed }) => [styles.placeRow, isSelected && styles.placeRowSelected, pressed && styles.pressed]}
                >
                  <Icon name={icon} color={isSelected ? colors.accentInk : colors.textMuted} />
                  <View style={styles.fill}>
                    <AppText variant="label">{item.label}</AppText>
                    <AppText variant="small" tone="muted">
                      {item.detail}
                    </AppText>
                  </View>
                  {isSelected && <Icon name="checkmark" color={colors.accentInk} />}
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
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  field: { gap: spacing.xs },
  pressed: { opacity: 0.6 },
  mapWrap: { alignItems: 'center', gap: spacing.lg },
  vehicle: {
    borderRadius: 44,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.soft,
    overflow: 'hidden',
  },
  windscreen: {
    height: 36,
    marginHorizontal: spacing.xl,
    marginTop: spacing.md,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cabin: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  seatRow: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'center' },
  seatSpace: { width: SEAT_W, height: SEAT_H },
  seat: {
    width: SEAT_W,
    minHeight: SEAT_H,
    borderRadius: radius.md,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xs,
    gap: 2,
    borderWidth: 1.5,
  },
  seatTop: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seatFree: { backgroundColor: colors.card, borderColor: colors.accent },
  // Mint with a Teal edge and Navy text: legible (7.7:1), where white on Teal is not.
  seatChosen: { backgroundColor: colors.mint, borderColor: colors.accent, borderWidth: 2 },
  // A dashed slate outline: plainly not a free seat, and visible on both the white legend and the Mist car body.
  seatTaken: { backgroundColor: 'transparent', borderColor: colors.textMuted, borderStyle: 'dashed' },
  seatWomen: { backgroundColor: colors.card, borderColor: colors.women, borderStyle: 'dashed' },
  seatDriver: { backgroundColor: colors.primary, borderColor: colors.primary },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendSwatch: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.md },
  stepButton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  stepButtonDisabled: { opacity: 0.5 },
  pickerField: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  pickerBoxed: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  pickerBoxedError: { borderColor: colors.danger },
  modal: { flex: 1, backgroundColor: colors.card },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  placeRowSelected: { backgroundColor: colors.soft },
  separator: { height: 1, backgroundColor: colors.border, marginLeft: 56 },
});
