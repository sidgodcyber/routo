/**
 * Positions Routo Partner could not send yet (D79). With no signal on the
 * highway, points wait here and go up, oldest first, when the signal returns,
 * so a trip's route history is complete. Where they are kept and how they are
 * sent is passed in, so this logic is tested without a phone.
 */
import type { LocationPoint } from './trips.ts';

export interface QueueStore {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

/** Sends one trip's points; throws when they did not go up. */
export type SendPoints = (tripId: string, points: LocationPoint[]) => Promise<unknown>;

interface QueuedPoint extends LocationPoint {
  trip_id: string;
}

/** About three days of points at one every 15 seconds; beyond that the oldest are dropped. */
export const MAX_QUEUED_POINTS = 20_000;
/** The most the database takes in one call. */
export const POINTS_PER_UPLOAD = 500;

/**
 * The server refused in words (SQLSTATE RT001: not this driver's trip, or the
 * trip ended more than a day ago): these points can never go up, so they are
 * dropped rather than retried forever. Anything else (no signal, server down)
 * keeps them for the next try.
 */
export function isPermanentRefusal(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'RT001';
}

export interface FlushResult {
  sent: number;
  dropped: number;
  waiting: number;
}

export interface LocationQueue {
  /** Keeps new points, then sends everything waiting. */
  add(tripId: string, points: readonly LocationPoint[]): Promise<FlushResult>;
  /** Sends everything waiting, for when the app opens or the trip ends. */
  flush(): Promise<FlushResult>;
  waiting(): Promise<number>;
}

export function createLocationQueue(store: QueueStore, send: SendPoints): LocationQueue {
  // One change at a time: the background task and the app can both reach the queue.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = chain.then(work, work);
    chain = next.catch(() => undefined);
    return next;
  };

  async function load(): Promise<QueuedPoint[]> {
    try {
      const parsed: unknown = JSON.parse((await store.read()) ?? '[]');
      return Array.isArray(parsed) ? (parsed as QueuedPoint[]) : [];
    } catch {
      return [];
    }
  }

  const save = (points: readonly QueuedPoint[]) => store.write(JSON.stringify(points));

  async function flushNow(): Promise<FlushResult> {
    let pending = await load();
    let sent = 0;
    let dropped = 0;
    while (pending.length > 0) {
      const tripId = pending[0]!.trip_id;
      const batch = pending.filter((p) => p.trip_id === tripId).slice(0, POINTS_PER_UPLOAD);
      try {
        await send(
          tripId,
          batch.map(({ trip_id: _trip, ...point }) => point),
        );
        sent += batch.length;
      } catch (error) {
        if (!isPermanentRefusal(error)) break;
        dropped += batch.length;
      }
      const done = new Set(batch);
      pending = pending.filter((p) => !done.has(p));
      await save(pending);
    }
    return { sent, dropped, waiting: pending.length };
  }

  return {
    add: (tripId, points) =>
      serial(async () => {
        const all = [...(await load()), ...points.map((p) => ({ ...p, trip_id: tripId }))];
        await save(all.slice(-MAX_QUEUED_POINTS));
        return flushNow();
      }),
    flush: () => serial(flushNow),
    waiting: () => serial(async () => (await load()).length),
  };
}
