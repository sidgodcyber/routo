import { describe, expect, it } from 'vitest';
import { isoDate, monthGrid, typeIndianDate } from './date-input.ts';
import { parseIndianDate } from './kyc.ts';

/** Types `keys` one at a time into an empty field, as the phone sends them. */
function typeKeys(keys: string, start = ''): string {
  let text = start;
  for (const key of keys) text = typeIndianDate(text, text + key);
  return text;
}

/** Presses backspace `times` times. */
function backspace(text: string, times = 1): string {
  let out = text;
  for (let i = 0; i < times; i += 1) out = typeIndianDate(out, out.slice(0, -1));
  return out;
}

describe('typing a date', () => {
  it('puts the slashes in: 09092030 becomes 09/09/2030', () => {
    expect(typeKeys('09092030')).toBe('09/09/2030');
  });

  it('adds the slash as soon as the day or the month is complete', () => {
    expect(typeKeys('0')).toBe('0');
    expect(typeKeys('09')).toBe('09/');
    expect(typeKeys('0909')).toBe('09/09/');
  });

  it('stops at eight digits and ignores anything but digits', () => {
    expect(typeKeys('0909203011')).toBe('09/09/2030');
    expect(typeKeys('09.09-2030')).toBe('09/09/2030');
  });

  it('removes a slash together with the digit before it', () => {
    expect(backspace('09/')).toBe('0');
    expect(backspace('09/09/')).toBe('09/0');
  });

  it('deletes digit by digit back to empty, each slash going with the digit before it', () => {
    const steps: string[] = [];
    let text = '09/09/2030';
    while (text !== '') {
      text = backspace(text);
      steps.push(text);
    }
    expect(steps).toEqual(['09/09/203', '09/09/20', '09/09/2', '09/09/', '09/0', '09/', '0', '']);
  });

  it('keeps a pasted date in DD/MM/YYYY and the form still validates it', () => {
    const pasted = typeIndianDate('', '09/09/2030');
    expect(pasted).toBe('09/09/2030');
    expect(parseIndianDate(pasted)).toBe('2030-09-09');
    expect(parseIndianDate(typeKeys('31022030'))).toBeNull();
  });
});

describe('the calendar', () => {
  it('lays a month out in Monday-first weeks', () => {
    // 1 December 2026 is a Tuesday.
    const weeks = monthGrid(2026, 12);
    expect(weeks[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
    expect(weeks.at(-1)).toEqual([28, 29, 30, 31, null, null, null]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it('knows February in leap years', () => {
    expect(monthGrid(2028, 2).flat().filter((d) => d !== null)).toHaveLength(29);
    expect(monthGrid(2027, 2).flat().filter((d) => d !== null)).toHaveLength(28);
  });

  it('writes the chosen day as an ISO date', () => {
    expect(isoDate(2030, 9, 9)).toBe('2030-09-09');
  });
});
