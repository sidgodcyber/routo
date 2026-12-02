import { describe, expect, it } from 'vitest';
import { VEHICLE_MODELS, findVehicleModel, vehicleName } from './vehicle-models.ts';

describe('the vehicle model list', () => {
  it('has the common outstation vehicles, each once', () => {
    const names = VEHICLE_MODELS.map(vehicleName);
    for (const name of ['Toyota Innova Crysta', 'Toyota Innova Hycross', 'Maruti Suzuki Ertiga', 'Kia Carens', 'Maruti Suzuki Dzire', 'Honda Amaze', 'Hyundai Aura', 'Force Tempo Traveller']) {
      expect(names).toContain(name);
    }
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(VEHICLE_MODELS.map((v) => v.key)).size).toBe(VEHICLE_MODELS.length);
  });

  it('finds a listed model whatever the case or spacing', () => {
    expect(findVehicleModel('toyota', 'innova  crysta')?.key).toBe('toyota-innova-crysta');
    expect(findVehicleModel('Mahindra', 'Scorpio N')?.key).toBe('mahindra-scorpio-n');
  });

  it('does not match a misspelling: that is what the list prevents', () => {
    expect(findVehicleModel('Toyota', 'Innova crusta')).toBeUndefined();
  });
});
