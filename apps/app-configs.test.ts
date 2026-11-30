/**
 * What each app asks Android and iOS for, read after Expo's config plugins have
 * run, exactly as a build would see it (`expo config --type introspect`).
 *
 * - Routo must never request background location (D42).
 * - Routo Partner must, for live tracking during a trip.
 * - The two apps must differ in ID, name and link scheme, to be published
 *   side by side (D39, D40).
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const appsDir = dirname(fileURLToPath(import.meta.url));

interface Introspected {
  name: string;
  scheme: string;
  android: { package: string };
  ios: { bundleIdentifier: string; infoPlist?: { UIBackgroundModes?: string[] } };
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

const BACKGROUND_LOCATION = 'android.permission.ACCESS_BACKGROUND_LOCATION';
const LOCATION_SERVICE = 'android.permission.FOREGROUND_SERVICE_LOCATION';

let routo: Introspected;
let partner: Introspected;

beforeAll(() => {
  routo = introspect('passenger');
  partner = introspect('driver');
});

describe('Routo (apps/passenger)', () => {
  it('is named Routo, with its own ID and scheme', () => {
    expect(routo.name).toBe('Routo');
    expect(routo.android.package).toBe('in.routo.app');
    expect(routo.ios.bundleIdentifier).toBe('in.routo.app');
    expect(routo.scheme).toBe('routo');
  });

  it('never requests background location', () => {
    expect(granted(routo)).not.toContain(BACKGROUND_LOCATION);
    expect(granted(routo)).not.toContain(LOCATION_SERVICE);
    expect(routo.ios.infoPlist?.UIBackgroundModes ?? []).not.toContain('location');
  });

  it('strips background location even if a library adds it later', () => {
    expect(removed(routo)).toEqual(expect.arrayContaining([BACKGROUND_LOCATION, LOCATION_SERVICE]));
  });
});

describe('Routo Partner (apps/driver)', () => {
  it('is named Routo Partner, with its own ID and scheme', () => {
    expect(partner.name).toBe('Routo Partner');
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
});

describe('the two apps', () => {
  it('can be installed side by side', () => {
    expect(routo.android.package).not.toBe(partner.android.package);
    expect(routo.ios.bundleIdentifier).not.toBe(partner.ios.bundleIdentifier);
    expect(routo.scheme).not.toBe(partner.scheme);
  });
});
