/**
 * What each app asks Android and iOS for, read after Expo's config plugins have
 * run, exactly as a build would see it (`expo config --type introspect`).
 *
 * - Routo must never request background location (D42).
 * - Routo Partner must, for live tracking during a trip.
 * - The two apps must differ in ID, name and link scheme, to be published
 *   side by side (D39, D40).
 */
import { BRAND } from '../packages/shared/src/brand.ts';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const appsDir = dirname(fileURLToPath(import.meta.url));

interface Introspected {
  name: string;
  scheme: string;
  android: { package: string };
  ios: {
    bundleIdentifier: string;
    infoPlist?: { UIBackgroundModes?: string[]; NSCameraUsageDescription?: string; NSMicrophoneUsageDescription?: string };
  };
  _internal: {
    modResults: {
      android: { manifest: { manifest: { 'uses-permission'?: { $: Record<string, string> }[] } } };
    };
  };
}

function introspect(app: string): Introspected {
  const result = spawnSync('pnpm', ['exec', 'expo', 'config', '--type', 'introspect', '--json'], {
    cwd: join(appsDir, app),
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, CI: '1' },
  });
  if (result.status !== 0) throw new Error(`expo config failed for ${app}:\n${result.stderr}`);
  return JSON.parse(result.stdout) as Introspected;
}

/** Permissions the built app will hold. Entries marked tools:node="remove" are stripped from it. */
function granted(config: Introspected): string[] {
  const entries = config._internal.modResults.android.manifest.manifest['uses-permission'] ?? [];
  return entries.filter((p) => p.$['tools:node'] !== 'remove').map((p) => p.$['android:name']!);
}

function removed(config: Introspected): string[] {
  const entries = config._internal.modResults.android.manifest.manifest['uses-permission'] ?? [];
  return entries.filter((p) => p.$['tools:node'] === 'remove').map((p) => p.$['android:name']!);
}

const CAMERA = 'android.permission.CAMERA';
const RECORD_AUDIO = 'android.permission.RECORD_AUDIO';
const BACKGROUND_LOCATION = 'android.permission.ACCESS_BACKGROUND_LOCATION';
const LOCATION_SERVICE = 'android.permission.FOREGROUND_SERVICE_LOCATION';

let routo: Introspected;
let partner: Introspected;

beforeAll(() => {
  routo = introspect('passenger');
  partner = introspect('driver');
});

describe('the passenger app (apps/passenger)', () => {
  it('is named from the brand file, with its own ID and scheme', () => {
    expect(routo.name).toBe(BRAND.name);
    expect(routo.android.package).toBe('in.routo.app');
    expect(routo.ios.bundleIdentifier).toBe('in.routo.app');
    expect(routo.scheme).toBe('routo');
  });

  it('never requests background location', () => {
    expect(granted(routo)).not.toContain(BACKGROUND_LOCATION);
    expect(granted(routo)).not.toContain(LOCATION_SERVICE);
    expect(routo.ios.infoPlist?.UIBackgroundModes ?? []).not.toContain('location');
  });

  it('does not ask for the camera (Phase 3 adds it to Routo Partner only)', () => {
    expect(granted(routo)).not.toContain(CAMERA);
  });

  it('strips background location even if a library adds it later', () => {
    expect(removed(routo)).toEqual(expect.arrayContaining([BACKGROUND_LOCATION, LOCATION_SERVICE]));
  });
});

describe('the partner app (apps/driver)', () => {
  it('is named from the brand file, with its own ID and scheme', () => {
    expect(partner.name).toBe(BRAND.partnerName);
    expect(partner.android.package).toBe('in.routo.partner');
    expect(partner.ios.bundleIdentifier).toBe('in.routo.partner');
    expect(partner.scheme).toBe('routopartner');
  });

  it('requests background location, with the foreground service Android requires', () => {
    expect(granted(partner)).toEqual(
      expect.arrayContaining([
        'android.permission.ACCESS_FINE_LOCATION',
        BACKGROUND_LOCATION,
        'android.permission.FOREGROUND_SERVICE',
        LOCATION_SERVICE,
      ]),
    );
    expect(partner.ios.infoPlist?.UIBackgroundModes).toContain('location');
  });

  // expo-image-picker's own manifest adds the camera permission when Gradle merges it,
  // after this introspection; what the config controls is checked here.
  it('explains the camera, used for KYC photos, and never records audio', () => {
    expect(granted(partner)).not.toContain(RECORD_AUDIO);
    expect(removed(partner)).toContain(RECORD_AUDIO);
    expect(partner.ios.infoPlist?.NSCameraUsageDescription).toMatch(/photograph your licence/);
    expect(partner.ios.infoPlist?.NSMicrophoneUsageDescription).toBeUndefined();
  });
});

describe('the two apps', () => {
  it('can be installed side by side', () => {
    expect(routo.android.package).not.toBe(partner.android.package);
    expect(routo.ios.bundleIdentifier).not.toBe(partner.ios.bundleIdentifier);
    expect(routo.scheme).not.toBe(partner.scheme);
  });
});
