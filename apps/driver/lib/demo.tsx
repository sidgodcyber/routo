import type { Account, TripStatus } from '@routo/shared';
import type { ChainClaim, Manifest, PartnerData, TripDetail } from '@routo/mobile';
import { type ReactNode, createContext, useCallback, useContext, useMemo, useState } from 'react';
import { DEMO_ACCOUNT, DEMO_CLAIMS, DEMO_PARTNER_DATA, createDemoManifests, createDemoTrips } from './demo-data.ts';

interface DemoContextValue {
  demoActive: boolean;
  enterDemo: () => void;
  exitDemo: () => void;
  account: Account;
  partnerData: PartnerData;
  trips: TripDetail[];
  manifests: Record<string, Manifest>;
  claims: ChainClaim[];
  getTrip: (id: string | undefined) => TripDetail | undefined;
  getManifest: (id: string | undefined) => Manifest | undefined;
  publishTrip: (id: string) => void;
  deleteTrip: (id: string) => void;
  cancelTrip: (id: string) => void;
  startTrip: (id: string) => void;
  endTrip: (id: string) => void;
  acceptSegment: (claimId: string, startSeq: number, seats: number) => { pricePaise: number } | null;
}

const DemoContext = createContext<DemoContextValue | null>(null);

/**
 * Doorway Partner's demo mode: the whole partner app with sample data, no
 * backend and no sign-in, so the screens can be tried before a local Supabase
 * stack (or a phone test) is set up. Mirrors Doorway's demo (apps/passenger/lib/demo.tsx).
 */
export function DemoProvider({ children }: { children: ReactNode }) {
  const [demoActive, setDemoActive] = useState(false);
  const [trips, setTrips] = useState<TripDetail[]>(() => createDemoTrips());
  const [manifests, setManifests] = useState<Record<string, Manifest>>(() => createDemoManifests());
  const [claims, setClaims] = useState<ChainClaim[]>(DEMO_CLAIMS);

  const enterDemo = useCallback(() => setDemoActive(true), []);
  const exitDemo = useCallback(() => setDemoActive(false), []);

  const setStatus = useCallback((id: string, status: TripStatus) => {
    setTrips((prev) => prev.map((t) => (t.id === id ? { ...t, status } : t)));
  }, []);

  const publishTrip = useCallback((id: string) => setStatus(id, 'scheduled'), [setStatus]);
  const cancelTrip = useCallback((id: string) => setStatus(id, 'cancelled'), [setStatus]);
  const deleteTrip = useCallback((id: string) => setTrips((prev) => prev.filter((t) => t.id !== id)), []);

  const startTrip = useCallback(
    (id: string) => {
      setStatus(id, 'in_progress');
      setManifests((prev) => {
        const manifest = prev[id];
        if (manifest === undefined) return prev;
        return { ...prev, [id]: { ...manifest, final: true, generated_at: new Date().toISOString() } };
      });
    },
    [setStatus],
  );

  const endTrip = useCallback((id: string) => setStatus(id, 'completed'), [setStatus]);

  const acceptSegment = useCallback(
    (claimId: string, startSeq: number, seats: number) => {
      const claim = claims.find((c) => c.id === claimId);
      if (claim === undefined) return null;
      const legs = Math.max(1, claim.waypoints.length - 1);
      const pricePaise = Math.round(claim.price_paise / legs);
      setClaims((prev) =>
        prev.map((c) =>
          c.id === claimId
            ? {
                ...c,
                status: 'active',
                segments_count: c.segments_count + 1,
                segments: [
                  ...c.segments,
                  {
                    id: `demo-seg-${Date.now().toString(36)}`,
                    driver_id: DEMO_ACCOUNT.user_id,
                    driver_name: DEMO_ACCOUNT.full_name ?? 'You',
                    vehicle_label: 'Innova Crysta · AC',
                    start_seq: startSeq,
                    end_seq: startSeq + 1,
                    seats_available: seats,
                    price_paise: pricePaise,
                    status: 'accepted',
                  },
                ],
              }
            : c,
        ),
      );
      return { pricePaise };
    },
    [claims],
  );

  const getTrip = useCallback((id: string | undefined) => trips.find((t) => t.id === id), [trips]);
  const getManifest = useCallback((id: string | undefined) => (id === undefined ? undefined : manifests[id]), [manifests]);

  const value = useMemo<DemoContextValue>(
    () => ({
      demoActive,
      enterDemo,
      exitDemo,
      account: DEMO_ACCOUNT,
      partnerData: DEMO_PARTNER_DATA,
      trips,
      manifests,
      claims,
      getTrip,
      getManifest,
      publishTrip,
      deleteTrip,
      cancelTrip,
      startTrip,
      endTrip,
      acceptSegment,
    }),
    [demoActive, enterDemo, exitDemo, trips, manifests, claims, getTrip, getManifest, publishTrip, deleteTrip, cancelTrip, startTrip, endTrip, acceptSegment],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (ctx === null) throw new Error('useDemo() must be used inside <DemoProvider>');
  return ctx;
}
