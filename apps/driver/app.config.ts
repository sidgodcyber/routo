import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';

// The Supabase address and anon key come from .env at the repo root.
const rootEnv = join(__dirname, '..', '..', '.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/**
 * The EAS project for development builds (D76). Empty until `eas init`
 * creates the project; paste the ID it prints here (it is not a secret).
 */
const EAS_PROJECT_ID = '';

/** Working ID until the client's domain is confirmed (D40, README pre-release checklist). */
const APP_ID = 'in.routo.partner';

/**
 * Routo Partner, the driver app. It shares the driver's location in the
 * background while a trip is in progress (D42), with the notification Android
 * requires (Phase 6, D77).
 */
const LOCATION_REASON =
  'Routo Partner shares your location with your passengers and Routo while a trip is in progress, including when the app is in the background.';

const CAMERA_REASON =
  'Routo Partner uses the camera to photograph your licence, vehicle papers and yourself for verification.';
const PHOTOS_REASON = 'Routo Partner lets you choose photos of your documents for verification.';

const config: ExpoConfig = {
  name: 'Routo Partner',
  slug: 'routo-partner',
  scheme: 'routopartner',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: APP_ID,
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#10201C' },
  },
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: false,
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    // A development build (D76): background location cannot run in Expo Go.
    'expo-dev-client',
    [
      // KYC: photos of documents and of the driver. No microphone: nothing here records video.
      'expo-image-picker',
      {
        cameraPermission: CAMERA_REASON,
        photosPermission: PHOTOS_REASON,
        microphonePermission: false,
      },
    ],
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: '#10201C' }],
    [
      'expo-location',
      {
        locationAlwaysAndWhenInUsePermission: LOCATION_REASON,
        locationWhenInUsePermission: LOCATION_REASON,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        isIosBackgroundLocationEnabled: true,
      },
    ],
  ],
  experiments: { typedRoutes: true },
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
    ...(EAS_PROJECT_ID !== '' && { eas: { projectId: EAS_PROJECT_ID } }),
  },
};

export default config;
