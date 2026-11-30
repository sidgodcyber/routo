import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests for the scripts that need nothing running. See vitest.supabase.config.ts
// for the ones that need the local Supabase stack.
export default defineConfig({
  test: {
    root: dirname(fileURLToPath(import.meta.url)),
    include: ['*.test.ts'],
    exclude: ['*.supabase.test.ts'],
  },
});
