import { describe, expect, it } from 'vitest';
import { JOURNEY_STEPS, journeyStep } from './journey-step.ts';

describe('the live journey bar', () => {
  it('waits at Pickup until the driver starts the trip', () => {
    for (const status of ['draft', 'scheduled', 'booking_closed'] as const) expect(journeyStep(status)).toBe(0);
  });

  it('moves to On the road, then Arrived', () => {
    expect(JOURNEY_STEPS[journeyStep('in_progress')]).toBe('On the road');
    expect(JOURNEY_STEPS[journeyStep('completed')]).toBe('Arrived');
  });

  it('shows no bar for a cancelled trip', () => {
    expect(journeyStep('cancelled')).toBe(-1);
  });
});
