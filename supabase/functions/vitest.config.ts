import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The Edge Functions' shared code, which is plain TypeScript (D71). No Docker needed.
export default defineConfig({
  test: {
    root: dirname(fileURLToPath(import.meta.url)),
    include: ['_shared/*.test.ts'],
  },
});
