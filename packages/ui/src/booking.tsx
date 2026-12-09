/**
 * Pieces of Doorway's search and booking screens: the photorealistic top-down
 * vehicle seat map (matching the target UI), passenger count stepper, and
 * place/list pickers.
 */
import { type MapSeat, type SeatCell, canChoose, seatDescription, seatGrid } from '@routo/shared';
import { useState } from 'react';
import { FlatList, Image, type ImageSourcePropType, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Icon, type IconName, IconButton } from './components.tsx';
import { MIN_TOUCH, colors, radius, spacing, type } from './theme.ts';

// ---------------------------------------------------------------------------
// Seat map (photorealistic top-down car + interactive seat chips)
// ---------------------------------------------------------------------------

const CAR_W = 224;
const CAR_H = 334;

export function SeatMap({
  seats,
  chosen,
  onTapSeat,
  formatPrice,
  readOnly = false,
  showSeatChips = !readOnly,
  carImage,
}: {
  seats: readonly MapSeat[];
  chosen: readonly string[];
  onTapSeat: (seat: MapSeat) => void;
  formatPrice: (paise: number) => string;
  /** Shown but not choosable, such as on the driver's own trip. */
  readOnly?: boolean;
  /** Shows the 4-column quick-tap seat chips under the car diagram. */
  showSeatChips?: boolean;
  /** Top-down vehicle photo asset. */
  carImage?: ImageSourcePropType;
}) {
  const grid = seatGrid(seats);
  const anyWomen = seats.some((s) => s.women_only && canChoose(s));
  const sortedSeats = [...seats].sort((a, b) => a.seat_no - b.seat_no);

  return (
    <View style={styles.mapOuter}>
      <View style={styles.carAndLegendRow}>
        <View style={styles.carStage} accessibilityLabel="Seat map, front of the vehicle at the top">
          {carImage !== undefined ? (
            <Image source={carImage} style={styles.carImg} resizeMode="contain" />
          ) : (
            <View style={styles.fallbackCarBody} />
          )}

          {/* Unified dark cabin overlay inside the SUV roof opening */}
          <View style={styles.cabinOverlay}>
            {grid.map((row, r) => (
              <View key={r} style={styles.seatRow}>
                {row.map((cell, c) => (
                  <CabinCell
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

      {showSeatChips && sortedSeats.length > 0 && (
        <View style={styles.chipsCard}>
          <Text style={styles.chipsTitle}>Select your seat(s)</Text>
          <View style={styles.seatChipGrid}>
            {sortedSeats.map((seat) => {
              const open = canChoose(seat);
              const isChosen = chosen.includes(seat.seat_id);
              const price = formatPrice(seat.price_paise);
              return (
                <Pressable
                  key={seat.seat_id}
                  onPress={() => onTapSeat(seat)}
                  disabled={readOnly || !open}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isChosen, disabled: !open || readOnly }}
                  accessibilityLabel={seatDescription(seat, isChosen, price)}
                  style={({ pressed }) => [
                    styles.seatChip,
                    open ? styles.seatChipOpen : styles.seatChipBooked,
                    seat.women_only && open && !isChosen && styles.seatChipWomen,
                    isChosen && styles.seatChipSelected,
                    pressed && open && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.seatChipCode,
                      { color: isChosen ? colors.onPrimary : open ? colors.text : '#9FA9A5' },
                    ]}
                  >
                    {seat.seat_code}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

function CabinCell({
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
      <View style={[styles.cabinSeat, styles.cabinSeatDriver]} accessibilityLabel="Driver's seat">
        <View style={[styles.seatBolster, styles.bolsterDriver]} />
      </View>
    );
  }
  const { seat } = cell;
  const open = canChoose(seat);
  const price = formatPrice(seat.price_paise);
  const women = seat.women_only && open && !chosen;
  return (
    <Pressable
      onPress={() => onTapSeat(seat)}
      disabled={readOnly}
      accessibilityRole="button"
      accessibilityState={{ selected: chosen, disabled: !open || readOnly }}
      accessibilityLabel={seatDescription(seat, chosen, price)}
      style={({ pressed }) => [
        styles.cabinSeat,
        open ? styles.cabinSeatAvailable : styles.cabinSeatBooked,
        women && styles.cabinSeatWomen,
        chosen && styles.cabinSeatChosen,
        pressed && open && styles.pressed,
      ]}
    >
      <View
        style={[
          styles.seatBolster,
          open ? styles.bolsterAvailable : styles.bolsterBooked,
          women && styles.bolsterWomen,
          chosen && styles.bolsterChosen,
        ]}
      />
      {chosen ? (
        <View style={styles.chosenPillow} />
      ) : women ? (
        <Icon name="woman-outline" size="sm" color={colors.onPrimary} />
      ) : (
        <Text style={[styles.cabinSeatCode, { color: open ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.75)' }]}>
          {seat.seat_code}
        </Text>
      )}
    </Pressable>
  );
}

function SeatLegend({ women }: { women: boolean }) {
  const item = (color: string, label: string) => (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
  return (
    <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {item('#1AB68B', 'Available')}
      {item('#939D99', 'Booked')}
      {item('#E2E7E5', 'Driver')}
      {women && item('#B4306A', 'Women only')}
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
  field: { gap: spacing.xs },
  pressed: { opacity: 0.6 },
  mapOuter: { gap: spacing.lg, width: '100%' },
  carAndLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  carStage: {
    width: CAR_W,
    height: CAR_H,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  carImg: {
    width: CAR_W,
    height: CAR_H,
  },
  fallbackCarBody: {
    width: 150,
    height: 306,
    borderRadius: 48,
    backgroundColor: '#EEF2F0',
    borderWidth: 2,
    borderColor: '#D6DFDB',
  },
  cabinOverlay: {
    position: 'absolute',
    top: 118,
    left: 60,
    width: 104,
    height: 159,
    borderRadius: 16,
    backgroundColor: 'rgba(22, 26, 25, 0.92)',
    paddingVertical: 10,
    paddingHorizontal: 7,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  seatRow: {
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    width: '100%',
  },
  seatSpace: { width: 26, height: 41 },
  cabinSeat: {
    flex: 1,
    maxWidth: 35,
    height: 41,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 5,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cabinSeatAvailable: { backgroundColor: '#1FB88C' },
  cabinSeatChosen: {
    backgroundColor: '#0C8765',
    borderWidth: 1.5,
    borderColor: '#A6F4DC',
  },
  cabinSeatBooked: { backgroundColor: '#8B9490' },
  cabinSeatWomen: { backgroundColor: '#B4306A' },
  cabinSeatDriver: { backgroundColor: '#DDE2E0' },
  seatBolster: {
    position: 'absolute',
    top: 3,
    width: '62%',
    height: 5,
    borderRadius: 3,
  },
  bolsterAvailable: { backgroundColor: '#15916D' },
  bolsterChosen: { backgroundColor: '#075E46' },
  bolsterBooked: { backgroundColor: '#6E7773' },
  bolsterWomen: { backgroundColor: '#8B1E4E' },
  bolsterDriver: { backgroundColor: '#BAC2BF' },
  chosenPillow: {
    width: 12,
    height: 10,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
    marginTop: 4,
  },
  cabinSeatCode: { fontSize: 10, fontWeight: '700', marginTop: 4 },
  legend: { gap: 16, justifyContent: 'center', paddingRight: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  legendDot: { width: 11, height: 11, borderRadius: 3.5 },
  legendLabel: { fontSize: 13, fontWeight: '500', color: '#14201C' },
  chipsCard: {
    backgroundColor: colors.card,
    borderRadius: 20,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#0B2821',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  chipsTitle: { fontSize: 14.5, fontWeight: '700', color: '#14201C' },
  seatChipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  seatChip: {
    width: '22%',
    minWidth: 64,
    flexGrow: 1,
    maxWidth: '24%',
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  seatChipOpen: { backgroundColor: colors.card, borderColor: '#E3E9E6' },
  seatChipSelected: { backgroundColor: '#0D8A68', borderColor: '#0D8A68' },
  seatChipBooked: { backgroundColor: '#F3F5F4', borderColor: '#ECEFEF' },
  seatChipWomen: { backgroundColor: '#FCE8F1', borderColor: '#B4306A' },
  seatChipCode: { fontSize: 14.5, fontWeight: '700' },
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
