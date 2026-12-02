import { type TripFormData, type VehicleRecord, createTrip, fetchTripFormData, friendlyError, useAction, useSession } from '@routo/mobile';
import { BRAND, type TripFormErrors,
  type TripFormInput,
  formatINR,
  formatRegistration,
  indiaTime,
  parseTripForm,
  stopSchedule,
  tripEarnings,
  upcomingDays, } from '@routo/shared';
import {
  AppText,
  Button,
  Card,
  ChoiceChips,
  ErrorBanner,
  LoadingScreen,
  MessageScreen,
  MultiChoiceChips,
  Screen,
  SwitchRow,
  TextField,
  ValueRow,
} from '@routo/ui';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { SEAT_CLASS } from '../../lib/labels.ts';
import { usePartnerData } from '../../lib/use-partner-data.ts';

const EMPTY: TripFormInput = {
  routeId: undefined,
  vehicleId: undefined,
  date: undefined,
  time: '',
  basePrice: '',
  frontExtra: '',
  thirdRowDiscount: '',
  pickupHubIds: [],
  dropHubIds: [],
  returnDeal: false,
};

export default function NewTrip() {
  const { client, serverIsLocal } = useSession();
  const partner = usePartnerData();
  const [form, setForm] = useState<TripFormData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchTripFormData(client)
      .then((data) => active && setForm(data))
      .catch((e: unknown) => active && setLoadError(friendlyError(e, { serverIsLocal })));
    return () => {
      active = false;
    };
  }, [client, serverIsLocal]);

  const error = loadError ?? partner.error;
  if (form === null || partner.data === null) {
    return error === null ? <LoadingScreen /> : <MessageScreen title="Could not load" body={error} />;
  }

  // Seat by seat only: tempo travellers are whole-vehicle and not sold yet (D58).
  const vehicles = partner.data.vehicles.filter((v) => v.status === 'approved' && v.layout.passengerSeats <= 6);
  if (vehicles.length === 0) {
    return (
      <MessageScreen
        title="No vehicle to list yet"
        body="You need an approved car or SUV with up to 6 passenger seats. Check your vehicles on the Trips tab."
      />
    );
  }
  return <TripForm data={form} vehicles={vehicles} />;
}

function TripForm({
  data,
  vehicles,
}: {
  data: TripFormData;
  vehicles: VehicleRecord[];
}) {
  const { client } = useSession();
  const router = useRouter();
  const save = useAction();
  const days = useMemo(() => upcomingDays(new Date(), 14), []);

  const [input, setInput] = useState<TripFormInput>(() => ({
    ...EMPTY,
    vehicleId: vehicles.length === 1 ? vehicles[0]!.id : undefined,
  }));
  const [errors, setErrors] = useState<TripFormErrors>({});
  const set = <K extends keyof TripFormInput>(key: K) => (value: TripFormInput[K]) =>
    setInput((current) => ({ ...current, [key]: value }));

  const route = data.routes.find((r) => r.id === input.routeId);
  const vehicle = vehicles.find((v) => v.id === input.vehicleId);

  const chooseRoute = (routeId: string) => {
    const next = data.routes.find((r) => r.id === routeId);
    // Every hub on the route starts chosen; the driver removes the ones they skip.
    setInput((current) => ({
      ...current,
      routeId,
      returnDeal: false,
      pickupHubIds: next?.hubs.filter((h) => h.kind === 'pickup').map((h) => h.hubId) ?? [],
      dropHubIds: next?.hubs.filter((h) => h.kind === 'drop').map((h) => h.hubId) ?? [],
    }));
  };

  const toggle = (key: 'pickupHubIds' | 'dropHubIds') => (hubId: string) =>
    setInput((current) => ({
      ...current,
      [key]: current[key].includes(hubId) ? current[key].filter((h) => h !== hubId) : [...current[key], hubId],
    }));

  const parsed = parseTripForm(input, {
    now: new Date(),
    bookingCutoffMinutes: data.settings.bookingCutoffMinutes,
    seats: vehicle?.layout.seats ?? null,
  });
  const preview = parsed.ok
    ? {
        earnings: tripEarnings(parsed.seats, data.settings),
        stops: stopSchedule(
          route?.hubs ?? [],
          new Set([...input.pickupHubIds, ...input.dropHubIds]),
          new Date(parsed.args.p_departure_at),
        ),
      }
    : null;

  const submit = (publish: boolean) => {
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    let id = '';
    void save
      .run(async () => {
        id = await createTrip(client, parsed.args, publish);
      })
      .then((ok) => ok && router.replace(`/trips/${id}` as Href));
  };

  return (
    <Screen>
      <Card>
        <ChoiceChips
          label="Route"
          options={data.routes.map((r) => ({ value: r.id, label: `${r.origin} → ${r.destination}` }))}
          selected={input.routeId}
          onSelect={chooseRoute}
          error={errors.routeId}
        />
        <ChoiceChips
          label="Vehicle"
          options={vehicles.map((v) => ({ value: v.id, label: `${v.model} · ${formatRegistration(v.registration_number)}` }))}
          selected={input.vehicleId}
          onSelect={set('vehicleId')}
          error={errors.vehicleId}
        />
      </Card>

      <Card>
        <ChoiceChips label="Day" options={days} selected={input.date} onSelect={set('date')} error={errors.date} horizontal />
        <TextField
          label="Departure time"
          value={input.time}
          onChangeText={set('time')}
          placeholder="06:30"
          keyboardType="numbers-and-punctuation"
          maxLength={5}
          error={errors.time}
          hint={`24-hour clock, Indian time. Bookings close ${data.settings.bookingCutoffMinutes} minutes before.`}
        />
      </Card>

      {route !== undefined && (
        <Card>
          <MultiChoiceChips
            label="Pickups"
            options={route.hubs.filter((h) => h.kind === 'pickup').map((h) => ({ value: h.hubId, label: h.name }))}
            selected={input.pickupHubIds}
            onToggle={toggle('pickupHubIds')}
            error={errors.pickupHubIds}
            hint="The departure time is at your first pickup."
          />
          <MultiChoiceChips
            label="Drops"
            options={route.hubs.filter((h) => h.kind === 'drop').map((h) => ({ value: h.hubId, label: h.name }))}
            selected={input.dropHubIds}
            onToggle={toggle('dropHubIds')}
            error={errors.dropHubIds}
          />
        </Card>
      )}

      <Card>
        <TextField
          label="Seat price"
          prefix="₹"
          value={input.basePrice}
          onChangeText={set('basePrice')}
          keyboardType="number-pad"
          maxLength={6}
          error={errors.basePrice}
          hint="What a passenger pays for a middle-row seat, GST included."
        />
        <TextField
          label="Front seat costs more by (optional)"
          prefix="₹"
          value={input.frontExtra}
          onChangeText={set('frontExtra')}
          keyboardType="number-pad"
          maxLength={6}
          error={errors.frontExtra}
        />
        <TextField
          label="Third row costs less by (optional)"
          prefix="₹"
          value={input.thirdRowDiscount}
          onChangeText={set('thirdRowDiscount')}
          keyboardType="number-pad"
          maxLength={6}
          error={errors.thirdRowDiscount}
        />
        {route?.referenceFarePaise != null && (
          <SwitchRow
            label="Return trip deal"
            hint={`Shown as a saving against the regular fare of ${formatINR(route.referenceFarePaise)}. The seat price must be lower.`}
            value={input.returnDeal}
            onValueChange={set('returnDeal')}
          />
        )}
      </Card>

      {preview !== null && (
        <Card>
          <AppText variant="label">Stops</AppText>
          {preview.stops.map((s) => (
            <ValueRow key={s.hubId} label={`${s.kind === 'pickup' ? 'Pickup' : 'Drop'} · ${s.name}`} value={indiaTime(s.at)} />
          ))}
          <AppText variant="label">Seats</AppText>
          {preview.earnings.perSeat.map((s) => (
            <ValueRow
              key={s.seatCode}
              label={`${s.seatCode} · ${SEAT_CLASS[s.seatClass]}`}
              value={`${formatINR(s.pricePaise)} · you get ${formatINR(s.breakdown.driverNetPaise)}`}
            />
          ))}
          <ValueRow
            label="Every seat sold"
            value={`${formatINR(preview.earnings.full.pricePaise)} · you get ${formatINR(preview.earnings.full.driverNetPaise)}`}
            strong
          />
          <AppText variant="small" tone="muted">
            "You get" is the seat price less GST and {BRAND.name}'s commission, paid out weekly.
          </AppText>
        </Card>
      )}

      <ErrorBanner message={save.error} />
      <Button label="Publish trip" onPress={() => submit(true)} busy={save.busy} />
      <Button label="Save as draft" variant="secondary" onPress={() => submit(false)} disabled={save.busy} />
    </Screen>
  );
}
