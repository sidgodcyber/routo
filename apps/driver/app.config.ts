import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';

/**
 * The brand's names come from one file (D89): the name is provisional until
 * the client's trademark filing, and changes there rename this app.
 */
const BRAND = JSON.parse(readFileSync(join(__dirname, '..', '..', 'packages', 'shared', 'src', 'brand.json'), 'utf8')) as {
  name: string;
  partnerName: string;
};

// The Supabase address and anon key come from .env at the repo root.
const rootEnv = join(__dirname, '..', '..', '.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/**
 * The EAS project for development builds (D76). Empty until `eas init`
 * creates the project; paste the ID it prints here (it is not a secret).
 */
const EAS_PROJECT_ID: string = '477ede34-78ab-45ba-bd9f-48ecf3f704fd';

/** Working ID until the client's domain is confirmed (D40, README pre-release checklist). */
const APP_ID = 'in.routo.partner';

/**
 * The driver app (Doorway Partner). It shares the driver's location in the
 * background while a trip is in progress (D42), with the notification Android
 * requires (Phase 6, D77).
 */
const LOCATION_REASON = `${BRAND.partnerName} shares your location with your passengers and ${BRAND.name} while a trip is in progress, including when the app is in the background.`;

const CAMERA_REASON = `${BRAND.partnerName} uses the camera to photograph your licence, vehicle papers and yourself for verification.`;
const PHOTOS_REASON = `${BRAND.partnerName} lets you choose photos of your documents for verification.`;

const config: ExpoConfig = {
  name: BRAND.partnerName,
  slug: 'routo-partner',
  scheme: 'routopartner',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: APP_ID,
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#10264A' },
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
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: '#FFFFFF' }],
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
