import { describe, expect, it } from 'vitest';
import { COMPLAINT_CATEGORY_LABEL, DRIVER_COMPLAINT_CATEGORIES, PASSENGER_COMPLAINT_CATEGORIES, checkComplaint, isUrgentCategory } from './complaints.ts';

describe('complaints in the apps (D102)', () => {
  it('offers each side the kinds that fit it', () => {
    expect(PASSENGER_COMPLAINT_CATEGORIES).not.toContain('passenger_behaviour');
    expect(DRIVER_COMPLAINT_CATEGORIES).toContain('passenger_behaviour');
    expect(DRIVER_COMPLAINT_CATEGORIES).not.toContain('driver_behaviour');
    for (const c of [...PASSENGER_COMPLAINT_CATEGORIES, ...DRIVER_COMPLAINT_CATEGORIES]) expect(COMPLAINT_CATEGORY_LABEL[c]).toBeTruthy();
  });

  it('asks for the kind and enough detail', () => {
    expect(checkComplaint(undefined, 'short')).toEqual({
      category: 'Choose what it is about.',
      description: 'Tell us what happened (at least 10 characters).',
    });
    expect(checkComplaint('other', '   The AC did not work.   ')).toEqual({});
    expect(checkComplaint('other', 'x'.repeat(2001))).toEqual({ description: 'Keep it to 2,000 characters.' });
  });

  it('treats safety as urgent, pointing to SOS', () => {
    expect(isUrgentCategory('safety')).toBe(true);
    expect(isUrgentCategory('other')).toBe(false);
  });
});
