/**
 * Sharing the driver's location while a trip is in progress (D42, D77). A
 * background task receives batches of locations from Android, even with the
 * app in the background or closed, and sends them to Routo. Android shows a
 * notification for as long as it runs. Tracking stops when the trip ends.
 * Points sent with no signal wait in a queue on the phone and go up when the
 * signal returns, so the trip's route history is complete.
 *
 * Imported once from app/_layout.tsx: the task must be defined when the app
 * (or Android, waking it in the background) loads the JavaScript.
 */
import { BRAND } from '@routo/shared';
import { type LocationQueue, type RoutoClient, createLocationQueue, createRoutoClient, readSupabaseConfig, sendLocations, toPoint } from '@routo/mobile';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';
import * as TaskManager from 'expo-task-manager';

export const LOCATION_TASK = 'routo-trip-location';
const ACTIVE_TRIP_KEY = 'routo.activeTrip';

/** Seconds and metres between points: enough for a smooth map without draining the battery. */
const EVERY_MS = 15_000;
const EVERY_M = 25;

let client: RoutoClient | null = null;
function tripClient(): RoutoClient | null {
  if (client !== null) return client;
  const config = readSupabaseConfig(Constants.expoConfig?.extra);
  if (!config.ok) return null;
  client = createRoutoClient(config.config);
  return client;
}

/** The queue lives in a file in the app's own storage, which survives the app closing. */
const queueFile = new File(Paths.document, 'routo-location-queue.json');

let queue: LocationQueue | null = null;
function locationQueue(): LocationQueue | null {
  if (queue !== null) return queue;
  const c = tripClient();
  if (c === null) return null;
  queue = createLocationQueue(
    {
      read: async () => (queueFile.exists ? await queueFile.text() : null),
      write: async (text) => {
        if (!queueFile.exists) queueFile.create();
        await queueFile.write(text);
      },
    },
    (tripId, points) => sendLocations(c, tripId, points),
  );
  return queue;
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data || data.locations.length === 0) return;
  const tripId = await SecureStore.getItemAsync(ACTIVE_TRIP_KEY);
  const q = locationQueue();
  if (tripId === null || q === null) return;
  try {
    // Kept first, then sent with anything still waiting; with no signal they wait for the next batch.
    await q.add(tripId, data.locations.map(toPoint));
  } catch {
    // The phone's storage failed: nothing more can be done for these points.
  }
});

/**
 * Sends positions still waiting from a stretch without signal: when the app
 * opens, and when a trip ends. Returns how many are still waiting.
 */
export async function sendWaitingPositions(): Promise<number> {
  const q = locationQueue();
  if (q === null || !canTrackHere()) return 0;
  try {
    return (await q.flush()).waiting;
  } catch {
    return q.waiting();
  }
}

/** Expo Go cannot run background location; the development build can (D76). */
export function canTrackHere(): boolean {
  return Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
}

/** A refusal written for the driver; friendlyError() shows it as it is. */
export class TrackingError extends Error {
  readonly code = 'RT001';
}

/**
 * Asks for location "all the time" before a trip starts, so a driver who says
 * no finds out before passengers are waiting.
 */
export async function askForTrackingPermission(): Promise<void> {
  if (!canTrackHere()) {
    throw new TrackingError(`Starting trips needs the ${BRAND.partnerName} app installed from the development build, not Expo Go.`);
  }
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) throw new TrackingError(`Allow ${BRAND.partnerName} to use your location to start the trip.`);
  const background = await Location.requestBackgroundPermissionsAsync();
  if (!background.granted) {
    throw new TrackingError('Choose "Allow all the time" for location, so passengers can follow the car while the app is in the background.');
  }
}

export async function startTracking(tripId: string): Promise<void> {
  await SecureStore.setItemAsync(ACTIVE_TRIP_KEY, tripId);
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: EVERY_MS,
    distanceInterval: EVERY_M,
    deferredUpdatesInterval: EVERY_MS,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Sharing your location',
      notificationBody: 'Passengers can see where the car is until you end the trip.',
      notificationColor: '#0B4D3F',
      killServiceOnDestroy: false,
    },
  });
}

export async function stopTracking(): Promise<void> {
  await SecureStore.deleteItemAsync(ACTIVE_TRIP_KEY);
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
}

/** Whether this phone is sharing location for the given trip right now. */
export async function isTracking(tripId: string): Promise<boolean> {
  if (!canTrackHere()) return false;
  return (await SecureStore.getItemAsync(ACTIVE_TRIP_KEY)) === tripId && (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK));
}
