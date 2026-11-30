import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests for the scripts that run against the local Supabase stack (`pnpm db:start`).
export default defineConfig({
  test: {
    root: dirname(fileURLToPath(import.meta.url)),
    include: ['*.supabase.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
