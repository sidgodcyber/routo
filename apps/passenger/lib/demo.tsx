import type { Account, Gender } from '@routo/shared';
import type { BookingSummary, ChainClaim } from '@routo/mobile';
import { type ReactNode, createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  DEMO_ACCOUNT,
  DEMO_DAY,
  DEMO_HUBS,
  DEMO_RIDE_META,
  INITIAL_DEMO_BOOKING,
  INITIAL_DEMO_CHAINS,
  demoRidesForDate,
  demoSeatsForTrip,
} from './demo-data.ts';

interface DemoContextValue {
  demoActive: boolean;
  enterDemo: () => void;
  exitDemo: () => void;
  account: Account;
  bookings: BookingSummary[];
  chains: ChainClaim[];
  addDemoBooking: (input: {
    tripId: string;
    date: string;
    status?: 'pending_payment' | 'confirmed';
    seats: { seatId: string; seatCode: string; passengerName: string; gender: Gender; womenOnlyNeighbours: boolean; pricePaise: number }[];
  }) => string;
  confirmDemoBooking: (bookingId: string, finalTotalPaise?: number) => void;
  cancelDemoBooking: (bookingId: string) => void;
  createDemoChain: (input: { originHubId: string; destinationHubId: string; waypointNames: string[]; baseFarePaise: number }) => string;
  bookDemoChain: (input: { claimId: string; alightAtSeq: number; seatCode: string }) => string;
}

const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [demoActive, setDemoActive] = useState(false);
  const [bookings, setBookings] = useState<BookingSummary[]>([INITIAL_DEMO_BOOKING]);
  const [chains, setChains] = useState<ChainClaim[]>(INITIAL_DEMO_CHAINS);

  const enterDemo = useCallback(() => setDemoActive(true), []);
  const exitDemo = useCallback(() => setDemoActive(false), []);

  const addDemoBooking = useCallback(
    (input: {
      tripId: string;
      date: string;
      status?: 'pending_payment' | 'confirmed';
      seats: { seatId: string; seatCode: string; passengerName: string; gender: Gender; womenOnlyNeighbours: boolean; pricePaise: number }[];
    }) => {
      const rides = demoRidesForDate(input.date);
      const ride = rides.find((r) => r.trip_id === input.tripId) ?? rides[0]!;
      const fallbackSeats = demoSeatsForTrip(ride.trip_id);
      const totalPaise = input.seats.reduce((s, item) => s + item.pricePaise, 0) || fallbackSeats[0]!.price_paise;
      const id = `demo-booking-${Date.now().toString(36)}`;
      const code = `DW${Math.floor(1000 + Math.random() * 9000)}`;
      const bookingStatus = input.status ?? 'confirmed';
      const holdExpiresAt = bookingStatus === 'pending_payment' ? new Date(Date.now() + 10 * 60_000).toISOString() : null;
      const created: BookingSummary = {
        id,
        code,
        status: bookingStatus,
        totalPaise,
        gstPaise: Math.round(totalPaise * 0.048),
        holdExpiresAt,
        cancelReason: null,
        cancelledBy: null,
        createdAt: new Date().toISOString(),
        refundPaise: 0,
        cancellationFeePaise: 0,
        refunds: [],
        tripId: ride.trip_id,
        origin: 'Haldwani',
        destination: 'Delhi',
        pickup: { hubName: 'Haldwani, Uttarakhand', at: ride.pickup_at, lat: 29.2183, lng: 79.513 },
        drop: { hubName: 'Delhi, NCR', at: ride.drop_at, lat: 28.6469, lng: 77.316 },
        seats: input.seats.map((s) => ({
          seatCode: s.seatCode,
          passengerName: s.passengerName || 'Harshit Singh',
          passengerGender: s.gender,
          womenOnlyNeighbours: s.womenOnlyNeighbours,
          pricePaise: s.pricePaise,
        })),
      };
      void DEMO_RIDE_META;
      setBookings((prev) => [created, ...prev]);
      return id;
    },
    [],
  );

  const confirmDemoBooking = useCallback((bookingId: string, finalTotalPaise?: number) => {
    setBookings((prev) =>
      prev.map((b) =>
        b.id === bookingId
          ? {
              ...b,
              status: 'confirmed',
              holdExpiresAt: null,
              totalPaise: finalTotalPaise ?? b.totalPaise,
              gstPaise: Math.round((finalTotalPaise ?? b.totalPaise) * 0.048),
            }
          : b,
      ),
    );
  }, []);

  const cancelDemoBooking = useCallback((bookingId: string) => {
    setBookings((prev) =>
      prev.map((b) =>
        b.id === bookingId
          ? { ...b, status: 'cancelled', cancelledBy: 'passenger', refundPaise: b.totalPaise, cancellationFeePaise: 0 }
          : b,
      ),
    );
  }, []);

  const createDemoChain = useCallback(
    (input: { originHubId: string; destinationHubId: string; waypointNames: string[]; baseFarePaise: number }) => {
      const originHub = DEMO_HUBS.from.find((h) => h.hubId === input.originHubId);
      const destHub = DEMO_HUBS.to.find((h) => h.hubId === input.destinationHubId);
      const id = `chain-demo-${Date.now().toString(36)}`;
      const originName = originHub?.hubName ?? 'Haldwani, Uttarakhand';
      const destName = destHub?.hubName ?? 'Delhi, NCR';
      const allNames = [originName, ...input.waypointNames, destName];

      const newClaim: ChainClaim = {
        id,
        origin_hub_id: input.originHubId,
        destination_hub_id: input.destinationHubId,
        origin_name: originName,
        destination_name: destName,
        waypoints: allNames.map((_, idx) => `wp-${idx}`),
        waypoint_names: allNames,
        status: 'active',
        creator_id: DEMO_ACCOUNT.user_id,
        created_at: new Date().toISOString(),
        segments_count: Math.max(1, allNames.length - 1),
        available_seats: 4,
        price_paise: input.baseFarePaise,
        transfer_wait: '15 min transfer buffer',
        total_duration: '5h 20m',
        segments: allNames.slice(0, -1).map((_, idx) => ({
          id: `${id}-seg-${idx}`,
          driver_id: `drv-demo-${idx}`,
          driver_name: idx === 0 ? 'Amit Singh' : 'Rohit Sharma',
          vehicle_label: idx === 0 ? 'Innova Crysta · AC' : 'Kia Carens · AC',
          start_seq: idx,
          end_seq: idx + 1,
          seats_available: 4,
          price_paise: Math.round(input.baseFarePaise / Math.max(1, allNames.length - 1)),
          status: 'accepted',
        })),
      };
      setChains((prev) => [newClaim, ...prev]);
      return id;
    },
    [],
  );

  const bookDemoChain = useCallback(
    (input: { claimId: string; alightAtSeq: number; seatCode: string }) => {
      const claim = chains.find((c) => c.id === input.claimId) ?? chains[0]!;
      const covered = claim.segments.filter((s) => s.start_seq < input.alightAtSeq);
      const farePaise = covered.reduce((s, seg) => s + seg.price_paise, 0) || claim.price_paise;
      const dropName = claim.waypoint_names?.[input.alightAtSeq] ?? claim.destination_name ?? 'Delhi, NCR';

      setChains((prev) =>
        prev.map((c) =>
          c.id === claim.id
            ? {
                ...c,
                available_seats: Math.max(0, c.available_seats - 1),
                segments: c.segments.map((s) =>
                  s.start_seq < input.alightAtSeq ? { ...s, seats_available: Math.max(0, s.seats_available - 1) } : s,
                ),
              }
            : c,
        ),
      );

      const bookingId = `demo-chain-bk-${Date.now().toString(36)}`;
      const code = `CH${Math.floor(1000 + Math.random() * 9000)}`;
      const created: BookingSummary = {
        id: bookingId,
        code,
        status: 'confirmed',
        totalPaise: farePaise,
        gstPaise: Math.round(farePaise * 0.048),
        holdExpiresAt: null,
        cancelReason: null,
        cancelledBy: null,
        createdAt: new Date().toISOString(),
        refundPaise: 0,
        cancellationFeePaise: 0,
        refunds: [],
        tripId: 'demo-trip-1',
        origin: claim.origin_name?.split(',')[0] ?? 'Haldwani',
        destination: dropName.split(',')[0] ?? 'Delhi',
        pickup: { hubName: claim.origin_name ?? 'Haldwani, Uttarakhand', at: `${DEMO_DAY}T00:30:00.000Z`, lat: 29.2183, lng: 79.513 },
        drop: { hubName: dropName, at: `${DEMO_DAY}T05:50:00.000Z`, lat: 28.6469, lng: 77.316 },
        seats: [
          {
            seatCode: input.seatCode,
            passengerName: 'Harshit Singh',
            passengerGender: 'male',
            womenOnlyNeighbours: false,
            pricePaise: farePaise,
          },
        ],
      };
      setBookings((prev) => [created, ...prev]);
      return bookingId;
    },
    [chains],
  );

  const value = useMemo<DemoContextValue>(
    () => ({
      demoActive,
      enterDemo,
      exitDemo,
      account: DEMO_ACCOUNT,
      bookings,
      chains,
      addDemoBooking,
      confirmDemoBooking,
      cancelDemoBooking,
      createDemoChain,
      bookDemoChain,
    }),
    [demoActive, enterDemo, exitDemo, bookings, chains, addDemoBooking, confirmDemoBooking, cancelDemoBooking, createDemoChain, bookDemoChain],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (ctx === null) throw new Error('useDemo() must be used inside <DemoProvider>');
  return ctx;
}
