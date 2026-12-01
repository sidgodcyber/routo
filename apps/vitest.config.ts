import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Checks on the two apps' configuration. Each app's own code is covered by the
// packages it uses (shared, mobile) and by e2e/.
export default defineConfig({
  test: {
    root: dirname(fileURLToPath(import.meta.url)),
    include: ['*.test.ts', 'admin/lib/*.test.ts'],
    hookTimeout: 240_000,
  },
});
