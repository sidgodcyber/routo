import { describe, expect, it } from 'vitest';
import { MAX_QUEUED_POINTS, POINTS_PER_UPLOAD, type QueueStore, createLocationQueue } from './location-queue.ts';
import type { LocationPoint } from './trips.ts';

function memoryStore(): QueueStore & { text: string | null } {
  return {
    text: null,
    async read() {
      return this.text;
    },
    async write(text: string) {
      this.text = text;
    },
  };
}

const point = (i: number): LocationPoint => ({
  lat: 29 + i / 1000,
  lng: 79,
  accuracy_m: 5,
  speed_mps: 10,
  heading: 0,
  recorded_at: new Date(Date.UTC(2026, 11, 5, 0, 0, i)).toISOString(),
});

/** A server that is reachable or not, and records what reached it. */
function server() {
  const received: { tripId: string; points: LocationPoint[] }[] = [];
  let online = true;
  let refuseTrip: string | null = null;
  return {
    received,
    goOffline: () => (online = false),
    goOnline: () => (online = true),
    refuse: (tripId: string) => (refuseTrip = tripId),
    send: async (tripId: string, points: LocationPoint[]) => {
      if (!online) throw new TypeError('Network request failed');
      if (tripId === refuseTrip) throw Object.assign(new Error('This trip is not one of yours.'), { code: 'RT001' });
      received.push({ tripId, points });
    },
  };
}

describe('the location queue (D79)', () => {
  it('sends straight away when there is signal', async () => {
    const s = server();
    const q = createLocationQueue(memoryStore(), s.send);
    expect(await q.add('trip-1', [point(1), point(2)])).toEqual({ sent: 2, dropped: 0, waiting: 0 });
    expect(s.received).toHaveLength(1);
  });

  it('keeps points while there is no signal, and sends them all, oldest first, when it returns', async () => {
    const s = server();
    const q = createLocationQueue(memoryStore(), s.send);
    s.goOffline();
    await q.add('trip-1', [point(1)]);
    expect(await q.add('trip-1', [point(2), point(3)])).toEqual({ sent: 0, dropped: 0, waiting: 3 });

    s.goOnline();
    expect(await q.add('trip-1', [point(4)])).toEqual({ sent: 4, dropped: 0, waiting: 0 });
    expect(s.received.flatMap((r) => r.points).map((p) => p.recorded_at)).toEqual([1, 2, 3, 4].map((i) => point(i).recorded_at));
    expect(Object.keys(s.received[0]!.points[0]!)).not.toContain('trip_id');
  });

  it('uploads in batches the database accepts', async () => {
    const s = server();
    const q = createLocationQueue(memoryStore(), s.send);
    s.goOffline();
    await q.add('trip-1', Array.from({ length: 1200 }, (_, i) => point(i)));
    s.goOnline();
    expect(await q.flush()).toEqual({ sent: 1200, dropped: 0, waiting: 0 });
    expect(s.received.map((r) => r.points.length)).toEqual([POINTS_PER_UPLOAD, POINTS_PER_UPLOAD, 200]);
  });

  it('drops points the server refuses for good, and keeps going with the rest', async () => {
    const s = server();
    const q = createLocationQueue(memoryStore(), s.send);
    s.goOffline();
    await q.add('old-trip', [point(1)]);
    await q.add('trip-2', [point(2)]);
    s.goOnline();
    s.refuse('old-trip');
    expect(await q.flush()).toEqual({ sent: 1, dropped: 1, waiting: 0 });
    expect(s.received.map((r) => r.tripId)).toEqual(['trip-2']);
  });

  it('keeps the newest points when it is full', async () => {
    const s = server();
    const store = memoryStore();
    const q = createLocationQueue(store, s.send);
    s.goOffline();
    await q.add('trip-1', Array.from({ length: MAX_QUEUED_POINTS + 5 }, (_, i) => point(i)));
    expect(await q.waiting()).toBe(MAX_QUEUED_POINTS);
    const kept = JSON.parse(store.text!) as LocationPoint[];
    expect(kept[0]!.recorded_at).toBe(point(5).recorded_at);
  });

  it('loses nothing when the background task and the app reach it at the same time', async () => {
    const s = server();
    const q = createLocationQueue(memoryStore(), s.send);
    s.goOffline();
    await Promise.all([q.add('trip-1', [point(1)]), q.add('trip-1', [point(2)]), q.flush(), q.add('trip-1', [point(3)])]);
    expect(await q.waiting()).toBe(3);
  });

  it('starts empty if what was stored is damaged', async () => {
    const store = memoryStore();
    store.text = '{not json';
    const q = createLocationQueue(store, server().send);
    expect(await q.waiting()).toBe(0);
  });
});
