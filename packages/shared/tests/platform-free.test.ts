/**
 * packages/shared is also used by the admin dashboard (Next.js) and Edge
 * Functions (Deno), so it must never depend on React Native or Expo (D43).
 * Code for the phone belongs in packages/ui or packages/mobile.
 */
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const PHONE_ONLY = /^(react|react-native|react-dom|expo|@expo\/.*|expo-.*|@react-native.*|react-native-.*)$/;

async function sourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  // Tests never ship, and this one quotes phone-only imports on purpose.
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.test.ts'))
    .map((e) => join(e.parentPath, e.name));
}

/** The package names a file imports, e.g. 'zod' or 'react-native'. */
function importedPackages(source: string): string[] {
  const specifiers = [...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);
  return specifiers
    .filter((s) => !s.startsWith('.') && !s.startsWith('node:'))
    .map((s) => (s.startsWith('@') ? s.split('/').slice(0, 2).join('/') : s.split('/')[0]!));
}

describe('packages/shared stays platform-free', () => {
  it('no source file imports React, React Native or Expo', async () => {
    const offenders: string[] = [];
    for (const file of await sourceFiles(join(packageDir, 'src'))) {
      for (const name of importedPackages(await readFile(file, 'utf8'))) {
        if (PHONE_ONLY.test(name)) offenders.push(`${file}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('package.json depends on none of them', async () => {
    const pkg = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
    const names = ['dependencies', 'peerDependencies', 'devDependencies'].flatMap((k) => Object.keys(pkg[k] ?? {}));
    expect(names.filter((n) => PHONE_ONLY.test(n))).toEqual([]);
  });

  it('the check itself recognises phone-only packages', () => {
    expect(importedPackages("import { View } from 'react-native';\nimport * as S from 'expo-secure-store';"))
      .toEqual(['react-native', 'expo-secure-store']);
    expect(['react-native', 'expo-router', '@expo/vector-icons', 'zod'].map((n) => PHONE_ONLY.test(n)))
      .toEqual([true, true, true, false]);
  });
});
