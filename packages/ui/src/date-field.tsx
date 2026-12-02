/**
 * One date field for every typed date (licence, permit and insurance expiry,
 * the police certificate's issue date): the number pad, slashes put in while
 * typing (typeIndianDate), and a calendar button beside it. The calendar is
 * drawn here in plain React Native, so it needs no native date picker and no
 * new development build. The value stays the DD/MM/YYYY text the forms
 * already validate with parseIndianDate.
 */
import { MONTH_NAMES, formatIndianDate, indiaToday, isoDate, monthGrid, parseIndianDate, typeIndianDate } from '@routo/shared';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Icon, IconButton, TextField } from './components.tsx';
import { MIN_TOUCH, colors, radius, spacing } from './theme.ts';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

interface YearRange {
  from: number;
  to: number;
}

export function DateField({
  label,
  value,
  onChangeText,
  error,
  hint,
  years,
}: {
  label: string;
  /** DD/MM/YYYY, possibly half typed. */
  value: string;
  onChangeText: (value: string) => void;
  error?: string | undefined;
  hint?: string;
  /** The years the calendar offers. Defaults to ten back and twenty ahead. */
  years?: YearRange;
}) {
  const [open, setOpen] = useState(false);
  const thisYear = Number(indiaToday().slice(0, 4));
  const range = years ?? { from: thisYear - 10, to: thisYear + 20 };
  return (
    <>
      <TextField
        label={label}
        value={value}
        onChangeText={(next) => onChangeText(typeIndianDate(value, next))}
        keyboardType="number-pad"
        placeholder="DD/MM/YYYY"
        maxLength={10}
        {...(error !== undefined && { error })}
        {...(hint !== undefined && { hint })}
        trailing={
          <Pressable
            onPress={() => setOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Choose ${label.toLowerCase()} on a calendar`}
            hitSlop={4}
            style={({ pressed }) => [styles.calendarButton, pressed && styles.pressed]}
          >
            <Icon name="calendar-outline" color={colors.primary} />
          </Pressable>
        }
      />
      {open && (
        <CalendarSheet
          title={label}
          selected={parseIndianDate(value)}
          years={range}
          onClose={() => setOpen(false)}
          onPick={(iso) => {
            onChangeText(formatIndianDate(iso));
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** The month the calendar opens on: the chosen date's, else today's, kept inside the range. */
function startMonth(selected: string | null, years: YearRange): { year: number; month: number } {
  const iso = selected ?? indiaToday();
  const year = Math.min(Math.max(Number(iso.slice(0, 4)), years.from), years.to);
  return { year, month: Number(iso.slice(5, 7)) };
}

function CalendarSheet({
  title,
  selected,
  years,
  onClose,
  onPick,
}: {
  title: string;
  selected: string | null;
  years: YearRange;
  onClose: () => void;
  onPick: (iso: string) => void;
}) {
  const [shown, setShown] = useState(() => startMonth(selected, years));
  const [choosingYear, setChoosingYear] = useState(false);
  const today = indiaToday();

  const step = (delta: number) => {
    const index = shown.year * 12 + (shown.month - 1) + delta;
    const year = Math.floor(index / 12);
    if (year < years.from || year > years.to) return;
    setShown({ year, month: (index % 12) + 1 });
  };
  const atStart = shown.year === years.from && shown.month === 1;
  const atEnd = shown.year === years.to && shown.month === 12;
  const yearList = Array.from({ length: years.to - years.from + 1 }, (_, i) => years.from + i);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet}>
        <View style={styles.header}>
          <AppText variant="title">{title}</AppText>
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>

        <View style={styles.monthBar}>
          <MonthStep icon="chevron-back" label="Previous month" disabled={atStart || choosingYear} onPress={() => step(-1)} />
          <Pressable
            onPress={() => setChoosingYear((c) => !c)}
            accessibilityRole="button"
            accessibilityLabel={`${MONTH_NAMES[shown.month - 1]} ${shown.year}. Choose the year`}
            style={({ pressed }) => [styles.monthTitle, pressed && styles.pressed]}
          >
            <AppText variant="heading">
              {MONTH_NAMES[shown.month - 1]} {shown.year}
            </AppText>
            <Icon name="chevron-down" size="sm" color={colors.primary} />
          </Pressable>
          <MonthStep icon="chevron-forward" label="Next month" disabled={atEnd || choosingYear} onPress={() => step(1)} />
        </View>

        {choosingYear ? (
          <View style={styles.yearGrid}>
            {yearList.map((item) => {
              const isShown = item === shown.year;
              return (
                <Pressable
                  key={item}
                  onPress={() => {
                    setShown({ year: item, month: shown.month });
                    setChoosingYear(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isShown }}
                  style={({ pressed }) => [styles.yearCell, isShown && styles.cellChosen, pressed && styles.pressed]}
                >
                  <AppText variant="label" tone={isShown ? 'onPrimary' : 'default'}>
                    {String(item)}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.grid}>
            <View style={styles.week}>
              {WEEKDAYS.map((d) => (
                <View key={d} style={styles.cell}>
                  <AppText variant="caption" tone="muted">
                    {d}
                  </AppText>
                </View>
              ))}
            </View>
            {monthGrid(shown.year, shown.month).map((week, w) => (
              <View key={w} style={styles.week}>
                {week.map((day, d) => {
                  if (day === null) return <View key={d} style={styles.cell} />;
                  const iso = isoDate(shown.year, shown.month, day);
                  const isChosen = iso === selected;
                  const isToday = iso === today;
                  return (
                    <View key={d} style={styles.cell}>
                      <Pressable
                        onPress={() => onPick(iso)}
                        accessibilityRole="button"
                        accessibilityLabel={`${day} ${MONTH_NAMES[shown.month - 1]} ${shown.year}`}
                        accessibilityState={{ selected: isChosen }}
                        style={({ pressed }) => [
                          styles.day,
                          isToday && styles.dayToday,
                          isChosen && styles.cellChosen,
                          pressed && styles.pressed,
                        ]}
                      >
                        <AppText variant="label" tone={isChosen ? 'onPrimary' : 'default'}>
                          {String(day)}
                        </AppText>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ))}
            <AppText variant="small" tone="muted">
              Tap a day to fill it in. You can also type the date.
            </AppText>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

function MonthStep({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.monthStep, disabled && styles.disabled, pressed && styles.pressed]}
    >
      <Icon name={icon} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  calendarButton: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.3 },
  sheet: { flex: 1, backgroundColor: colors.card },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  monthTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: MIN_TOUCH, paddingHorizontal: spacing.sm },
  monthStep: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  grid: { paddingHorizontal: spacing.md, gap: spacing.xs },
  week: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: MIN_TOUCH },
  day: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayToday: { borderWidth: 1, borderColor: colors.accent },
  cellChosen: { backgroundColor: colors.primary, borderColor: colors.primary },
  yearGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.md, rowGap: spacing.sm },
  yearCell: {
    width: '25%',
    height: MIN_TOUCH,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
