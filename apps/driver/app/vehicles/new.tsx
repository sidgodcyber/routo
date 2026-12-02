import { addVehicle, useAction, useSession } from '@routo/mobile';
import { BRAND, LAYOUT_CHOICES, type LayoutCode, type VehicleFormErrors, type VehicleFormInput, parseVehicleForm } from '@routo/shared';
import { AppText, Button, Card, ChoiceChips, ErrorBanner, Screen, SwitchRow, TextField } from '@routo/ui';
import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';

const EMPTY: VehicleFormInput = {
  registration: '',
  make: '',
  model: '',
  colour: '',
  year: '',
  layout: undefined,
  hasAc: true,
};

/** Adds a vehicle; its papers are uploaded on the next screen. */
export default function NewVehicle() {
  const { client, userId } = useSession();
  const router = useRouter();
  const save = useAction();
  const [input, setInput] = useState<VehicleFormInput>(EMPTY);
  const [errors, setErrors] = useState<VehicleFormErrors>({});
  const set = <K extends keyof VehicleFormInput>(key: K) => (value: VehicleFormInput[K]) =>
    setInput((current) => ({ ...current, [key]: value }));

  const onSave = () => {
    if (userId === null) return;
    const parsed = parseVehicleForm(input);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    let id = '';
    void save
      .run(async () => {
        id = await addVehicle(client, userId, parsed.form);
      })
      .then((ok) => ok && router.replace(`/vehicles/${id}` as Href));
  };

  return (
    <Screen>
      <AppText tone="muted">
        Only commercial (yellow-plate) vehicles can be listed on {BRAND.name}. Next you will add photos of the RC, permit and
        insurance.
      </AppText>
      <Card>
        <TextField
          label="Registration number"
          value={input.registration}
          onChangeText={set('registration')}
          placeholder="UK 04 TA 1234"
          autoCapitalize="characters"
          maxLength={16}
          error={errors.registration}
        />
        <TextField label="Make" value={input.make} onChangeText={set('make')} placeholder="Toyota" error={errors.make} />
        <TextField
          label="Model"
          value={input.model}
          onChangeText={set('model')}
          placeholder="Innova Crysta"
          error={errors.model}
        />
        <TextField label="Colour (optional)" value={input.colour} onChangeText={set('colour')} error={errors.colour} />
        <TextField
          label="Year (optional)"
          value={input.year}
          onChangeText={set('year')}
          keyboardType="number-pad"
          maxLength={4}
          error={errors.year}
        />
      </Card>
      <Card>
        <ChoiceChips<LayoutCode>
          label="Seats"
          options={LAYOUT_CHOICES}
          selected={input.layout as LayoutCode | undefined}
          onSelect={set('layout')}
          error={errors.layout}
        />
        {input.layout === 'tempo_12' && (
          <AppText variant="small" tone="muted">
            Tempo travellers can only be booked as a whole vehicle, which {BRAND.name} does not offer yet. You can add it now
            and list it later.
          </AppText>
        )}
        <SwitchRow label="Air conditioning" value={input.hasAc} onValueChange={set('hasAc')} />
      </Card>
      <ErrorBanner message={save.error} />
      <Button label="Save and add papers" onPress={onSave} busy={save.busy} />
    </Screen>
  );
}
