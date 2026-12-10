/**
 * Ratings both ways (D101): how a driver's rating is shown, and the words
 * for each number of stars.
 */

/** A driver's average is shown from this many ratings; before that, "New on Doorway", so one early rating does not define them. */
export const MIN_RATINGS_SHOWN = 3;

/** How long after a trip ends it can still be rated, as the database allows. */
export const RATING_WINDOW_DAYS = 14;

/** "4.5 (12)", or null while there are too few ratings to show. */
export function ratingSummary(avg: number | string | null, count: number): string | null {
  if (avg === null || count < MIN_RATINGS_SHOWN) return null;
  const value = typeof avg === 'string' ? Number(avg) : avg;
  if (!Number.isFinite(value)) return null;
  return `${value.toFixed(1)} (${count})`;
}

/** What each number of stars means, said aloud and shown under the stars. */
export const STAR_WORDS = ['Poor', 'Not good', 'Okay', 'Good', 'Excellent'] as const;

export function starWord(stars: number): string {
  return STAR_WORDS[stars - 1] ?? '';
}
