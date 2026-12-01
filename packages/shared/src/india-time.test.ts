import { describe, expect, it } from 'vitest';
import {
  addDays,
  formatDayLabel,
  formatIndiaDateTime,
  indiaDate,
  indiaDateTime,
  indiaTime,
  parseClockTime,
  upcomingDays,
} from './india-time.ts';

describe('Indian time, whatever the device is set to', () => {
  it('reads the date and time in India from an instant', () => {
    // 20:00 UTC is 01:30 the next morning in India.
    const instant = new Date('2026-12-02T20:00:00Z');
    expect(indiaDate(instant)).toBe('2026-12-03');
    expect(indiaTime(instant)).toBe('01:30');
  });

  it('turns a date and time in India into the right instant', () => {
    expect(indiaDateTime('2026-12-03', '06:30').toISOString()).toBe('2026-12-03T01:00:00.000Z');
    expect(indiaDateTime('2026-12-03', '00:15').toISOString()).toBe('2026-12-02T18:45:00.000Z');
  });

  it('labels days for a picker, starting today in India', () => {
    const lateEveningUtc = new Date('2026-12-02T19:00:00Z'); // 00:30 on 3 Dec in India
    const days = upcomingDays(lateEveningUtc, 3);
    expect(days).toEqual([
      { value: '2026-12-03', label: 'Today' },
      { value: '2026-12-04', label: 'Tomorrow' },
      { value: '2026-12-05', label: 'Sat 5 Dec' },
    ]);
  });

  it('formats days and instants', () => {
    expect(formatDayLabel('2026-12-31')).toBe('Thu 31 Dec');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(formatIndiaDateTime(new Date('2026-12-03T01:00:00Z'))).toBe('Thu 3 Dec, 06:30');
  });

  it('accepts clock times the way drivers type them', () => {
    expect(parseClockTime('6:30')).toBe('06:30');
    expect(parseClockTime('06:30')).toBe('06:30');
    expect(parseClockTime('0630')).toBe('06:30');
    expect(parseClockTime('23.05')).toBe('23:05');
    expect(parseClockTime('24:00')).toBeNull();
    expect(parseClockTime('6:75')).toBeNull();
    expect(parseClockTime('6 pm')).toBeNull();
  });
});
