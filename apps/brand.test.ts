/**
 * The brand lives in one file (D89): packages/shared/src/brand.json. These
 * checks fail if a user-facing string anywhere in the apps, the shared UI and
 * mobile code, or the dashboard spells out the old name "Routo" again, and
 * if the names in brand.json drift from what the brief set.
 *
 * Code names stay as they are and are allowed: @routo/* package names,
 * RoutoClient, createRoutoClient, package IDs (in.routo.*) and link schemes.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../packages/shared/src/brand.ts';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');

const SOURCES = [
  'apps/passenger/app',
  'apps/passenger/components',
  'apps/passenger/lib',
  'apps/driver/app',
  'apps/driver/components',
  'apps/driver/lib',
  'apps/admin/app',
  'apps/admin/components',
  'apps/admin/lib',
  'packages/ui/src',
  'packages/mobile/src',
];

function files(dir: string): string[] {
  return readdirSync(join(repo, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(repo, path)).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

/** Text a person can read: string literals, template text and JSX text, with comments removed. */
function userFacingText(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const strings = [...code.matchAll(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g)].map((m) => m[0]);
  const jsxText = [...code.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)].map((m) => m[1]!);
  return [...strings, ...jsxText];
}

const CODE_NAMES = /@routo\/|RoutoClient|createRoutoClient|in\.routo\.|routo-partner|routopartner|'routo'/;

describe('the brand (D89)', () => {
  it('has the provisional names from the brief', () => {
    expect(BRAND).toMatchObject({
      name: 'Doorway',
      partnerName: 'Doorway Partner',
      opsName: 'Doorway Operations',
      storeTitle: 'Doorway: Intercity Rides',
    });
  });

  it('is never spelled out as "Routo" in text a person reads', () => {
    const offenders = SOURCES.flatMap(files).flatMap((path) =>
      userFacingText(readFileSync(join(repo, path), 'utf8'))
        .filter((text) => /\bRouto\b/.test(text) && !CODE_NAMES.test(text))
        .map((text) => `${relative(repo, join(repo, path))}: ${text.slice(0, 80)}`),
    );
    expect(offenders).toEqual([]);
  });

  it('gives both app configs their names from brand.json', () => {
    for (const app of ['passenger', 'driver']) {
      const config = readFileSync(join(repo, 'apps', app, 'app.config.ts'), 'utf8');
      expect(config).toContain("'brand.json'");
      expect(config).not.toMatch(/name: '[^']+',\n\s*slug/);
    }
  });
});
