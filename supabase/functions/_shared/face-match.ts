/**
 * Comparing the start-of-trip selfie with the driver's KYC photo (D27, D78).
 *
 * The brief asks for the selfie to be stored and face matching left as a
 * stub. This is the interface a provider will implement; until one is chosen,
 * `notChecked` answers for every selfie and trip_selfies.match_status stays
 * 'not_checked'. A future Edge Function will call a real matcher after
 * trip_start() and record its result in trip_selfies (match_status,
 * match_score), with the decision about what a mismatch means.
 */

export type FaceMatchStatus = 'not_checked' | 'matched' | 'mismatch';

export interface FaceMatchResult {
  status: FaceMatchStatus;
  /** 0 to 1, when the provider gives one. */
  score: number | null;
}

export interface FaceMatcher {
  /** Paths in Storage: the selfie (trip-selfies) and the KYC photo (kyc-documents). */
  compare(input: { selfiePath: string; referencePath: string }): Promise<FaceMatchResult>;
}

/** The stub: checks nothing, says so. */
export const notChecked: FaceMatcher = {
  compare: async () => ({ status: 'not_checked', score: null }),
};
