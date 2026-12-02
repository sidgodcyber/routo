/**
 * The three steps of the live journey bar, shared by the passenger app's
 * Live journey screen and the family tracking page so both say the same.
 */
export const JOURNEY_STEPS = ['Pickup', 'On the road', 'Arrived'] as const;

export type JourneyTripStatus = 'draft' | 'scheduled' | 'booking_closed' | 'in_progress' | 'completed' | 'cancelled';

/** Which step a trip is on (0 Pickup, 1 On the road, 2 Arrived), or -1 for a cancelled trip, which shows no bar. */
export function journeyStep(status: JourneyTripStatus): number {
  if (status === 'cancelled') return -1;
  if (status === 'in_progress') return 1;
  if (status === 'completed') return 2;
  return 0;
}
