/**
 * The vehicles drivers most often list for intercity trips, so the model is
 * picked rather than typed ("Innova crusta" happened). "Other" keeps free
 * text for anything not listed. The list only fills make and model; the
 * seat layout is still chosen separately, because the same model comes with
 * different seats.
 */
export interface VehicleModel {
  /** Stable key for the picker. */
  key: string;
  make: string;
  model: string;
  /** A hint for the seat layout, shown under the name. */
  detail: string;
}

export const OTHER_VEHICLE = 'other';

export const VEHICLE_MODELS: readonly VehicleModel[] = [
  { key: 'toyota-innova-crysta', make: 'Toyota', model: 'Innova Crysta', detail: 'MPV, 6 or 7 seats' },
  { key: 'toyota-innova-hycross', make: 'Toyota', model: 'Innova Hycross', detail: 'MPV, 6 or 7 seats' },
  { key: 'maruti-ertiga', make: 'Maruti Suzuki', model: 'Ertiga', detail: 'MPV, 6 seats' },
  { key: 'maruti-xl6', make: 'Maruti Suzuki', model: 'XL6', detail: 'MPV, captain seats' },
  { key: 'toyota-rumion', make: 'Toyota', model: 'Rumion', detail: 'MPV, 6 seats' },
  { key: 'kia-carens', make: 'Kia', model: 'Carens', detail: 'MPV, 6 or 7 seats' },
  { key: 'mahindra-scorpio-n', make: 'Mahindra', model: 'Scorpio-N', detail: 'SUV, 6 or 7 seats' },
  { key: 'mahindra-scorpio-classic', make: 'Mahindra', model: 'Scorpio Classic', detail: 'SUV, 6 or 7 seats' },
  { key: 'mahindra-xuv700', make: 'Mahindra', model: 'XUV700', detail: 'SUV, 6 or 7 seats' },
  { key: 'mahindra-marazzo', make: 'Mahindra', model: 'Marazzo', detail: 'MPV, 6 or 7 seats' },
  { key: 'maruti-dzire', make: 'Maruti Suzuki', model: 'Dzire', detail: 'Sedan, 4 seats' },
  { key: 'honda-amaze', make: 'Honda', model: 'Amaze', detail: 'Sedan, 4 seats' },
  { key: 'hyundai-aura', make: 'Hyundai', model: 'Aura', detail: 'Sedan, 4 seats' },
  { key: 'tata-tigor', make: 'Tata', model: 'Tigor', detail: 'Sedan, 4 seats' },
  { key: 'toyota-etios', make: 'Toyota', model: 'Etios', detail: 'Sedan, 4 seats' },
  { key: 'force-tempo-traveller', make: 'Force', model: 'Tempo Traveller', detail: 'Whole-vehicle only, 12 seats or more' },
];

/** "Toyota Innova Crysta" */
export function vehicleName(v: Pick<VehicleModel, 'make' | 'model'>): string {
  return `${v.make} ${v.model}`;
}

/** The listed model a make and model match (ignoring case and spacing), or undefined. */
export function findVehicleModel(make: string, model: string): VehicleModel | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[\s-]+/g, '');
  return VEHICLE_MODELS.find((v) => norm(v.make) === norm(make) && norm(v.model) === norm(model));
}
