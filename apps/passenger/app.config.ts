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

/** Working ID until the client's domain is confirmed (D40, README pre-release checklist). */
const APP_ID = 'in.routo.app';

/**
 * The passenger app (Doorway). It must never request background location (D42):
 * these permissions are blocked, so no library can add them.
 */
export const BLOCKED_PERMISSIONS = [
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
];

const config: ExpoConfig = {
  name: BRAND.name,
  slug: 'routo',
  scheme: 'routo',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: APP_ID,
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#10264A' },
    blockedPermissions: BLOCKED_PERMISSIONS,
  },
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: false,
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-splash-screen', { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: '#FFFFFF' }],
    [
      // Only in the foreground, at the moment SOS is pressed (D42). Never in the background.
      'expo-location',
      {
        locationWhenInUsePermission: `${BRAND.name} sends your location with an SOS so help can find you.`,
        isAndroidBackgroundLocationEnabled: false,
        isAndroidForegroundServiceEnabled: false,
        isIosBackgroundLocationEnabled: false,
      },
    ],
  ],
  experiments: { typedRoutes: true },
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
    // Where family links open (D80). Empty: the dashboard on the same computer as Supabase.
    trackingUrl: process.env.EXPO_PUBLIC_TRACKING_URL ?? '',
  },
};

export default config;
