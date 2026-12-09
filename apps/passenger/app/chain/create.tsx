import { createRouteClaim, fetchPlaces, useAction, useSession } from '@routo/mobile';
import { formatINR, placeOptions } from '@routo/shared';
import {
  AppText,
  Button,
  Card,
  ErrorBanner,
  MultiChoiceChips,
  Notice,
  PlacePicker,
  Screen,
  Stack,
  TextField,
} from '@routo/ui';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { useDemo } from '../../lib/demo.tsx';
import { DEMO_HUBS } from '../../lib/demo-data.ts';
import { useLoad } from '../../lib/use-load.ts';

/** Demo waypoints are names; the live app picks real hubs from the database. */
const DEMO_WAYPOINTS = [
  { value: 'Rudrapur Transit Hub', label: 'Rudrapur' },
  { value: 'Rampur Bypass', label: 'Rampur' },
  { value: 'Moradabad Zero Point', label: 'Moradabad' },
  { value: 'Hapur Toll Plaza', label: 'Hapur' },
] as const;

/** Create a custom multi-driver Chain Route Claim with waypoints. */
export default function CreateChain() {
  const router = useRouter();
  const { client, userId } = useSession();
  const { demoActive, createDemoChain } = useDemo();
  const { busy, error, run } = useAction();

  const places = useLoad((c) => fetchPlaces(c), [], { enabled: !demoActive });
  const hubs = demoActive ? DEMO_HUBS : places.data;
  const from = useMemo(() => placeOptions(hubs?.from ?? []), [hubs]);
  const to = useMemo(() => placeOptions(hubs?.to ?? []), [hubs]);

  const [fromKey, setFromKey] = useState<string | undefined>(demoActive ? 'hub:hub-haldwani-1' : undefined);
  const [toKey, setToKey] = useState<string | undefined>(demoActive ? 'hub:hub-delhi-1' : undefined);
  const [waypoints, setWaypoints] = useState<string[]>(demoActive ? ['Moradabad Zero Point'] : []);
  const [budgetRupees, setBudgetRupees] = useState('650');
  const [problem, setProblem] = useState<string | null>(null);

  // Live chain routes stop at real hubs, so the waypoint values are hub ids.
  // Demo routes only need readable names.
  const waypointOptions = useMemo(() => {
    if (demoActive) return DEMO_WAYPOINTS.map((w) => ({ value: w.value, label: w.label }));
    const all = [...(hubs?.from ?? []), ...(hubs?.to ?? [])];
    const seen = new Set<string>();
    return all
      .filter((hub) => {
        if (seen.has(hub.hubId)) return false;
        seen.add(hub.hubId);
        return true;
      })
      .map((hub) => ({ value: hub.hubId, label: `${hub.hubName} (${hub.cityName})` }));
  }, [demoActive, hubs]);

  const fromPlace = from.find((p) => p.key === fromKey);
  const toPlace = to.find((p) => p.key === toKey);

  function toggleWaypoint(val: string) {
    setWaypoints((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  }

  function submit() {
    if (!fromPlace || !toPlace) {
      setProblem('Choose both origin and destination hubs.');
      return;
    }
    const baseFarePaise = Math.max(10000, Math.round(Number(budgetRupees || '650') * 100));
    setProblem(null);

    if (demoActive) {
      const id = createDemoChain({
        originHubId: fromPlace.hubIds[0]!,
        destinationHubId: toPlace.hubIds[0]!,
        waypointNames: waypoints,
        baseFarePaise,
      });
      router.replace({ pathname: '/chain/[id]', params: { id } });
      return;
    }

    if (!userId) return;
    void run(async () => {
      const res = await createRouteClaim(client, {
        originHubId: fromPlace.hubIds[0]!,
        destinationHubId: toPlace.hubIds[0]!,
        waypoints,
        baseFarePaise,
      });
      router.replace({ pathname: '/chain/[id]', params: { id: res.claimId } });
    });
  }

  return (
    <Screen>
      <Stack gap="lg">
        <Stack gap="xs">
          <AppText variant="title">Request a Chain Route</AppText>
          <AppText tone="secondary">
            Pick your start, end, and transfer hubs. Verified drivers along the corridor can accept individual legs.
          </AppText>
        </Stack>

        <Card>
          <PlacePicker label="Origin" placeholder="Choose origin hub" options={from} selected={fromPlace} onSelect={setFromKey} />
          <PlacePicker label="Destination" placeholder="Choose destination hub" options={to} selected={toPlace} onSelect={setToKey} />
        </Card>

        <Card>
          <MultiChoiceChips
            label="Transfer waypoints (in order)"
            options={waypointOptions}
            selected={waypoints}
            onToggle={toggleWaypoint}
            hint="Drivers can pick up individual segments between these hubs."
          />
          <TextField
            label="Target total fare per seat (₹)"
            prefix="₹"
            value={budgetRupees}
            onChangeText={setBudgetRupees}
            keyboardType="number-pad"
            hint={`Estimated split across ${waypoints.length + 1} driver legs (~${formatINR(Math.round((Number(budgetRupees || '650') * 100) / (waypoints.length + 1)))} per leg).`}
          />
        </Card>

        <Notice icon="information-circle-outline">
          Once submitted, drivers in Doorway Partner see your route claim and commit to segments.
        </Notice>

        <ErrorBanner message={problem ?? error} />
        <Button label="Publish Chain Route" onPress={submit} busy={busy} icon="git-network-outline" />
      </Stack>
    </Screen>
  );
}

