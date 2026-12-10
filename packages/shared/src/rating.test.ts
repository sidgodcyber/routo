import { describe, expect, it } from 'vitest';
import { MIN_RATINGS_SHOWN, ratingSummary, starWord } from './rating.ts';

describe('showing a driver\'s rating (D101)', () => {
  it('waits for enough ratings before showing an average', () => {
    expect(MIN_RATINGS_SHOWN).toBe(3);
    expect(ratingSummary(5, 2)).toBeNull();
    expect(ratingSummary(null, 0)).toBeNull();
    expect(ratingSummary('4.50', 3)).toBe('4.5 (3)');
    expect(ratingSummary(4.25, 12)).toBe('4.3 (12)');
  });

  it('names each number of stars', () => {
    expect([1, 2, 3, 4, 5].map(starWord)).toEqual(['Poor', 'Not good', 'Okay', 'Good', 'Excellent']);
    expect(starWord(0)).toBe('');
  });
});
