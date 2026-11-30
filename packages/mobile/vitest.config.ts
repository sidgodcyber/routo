import { defineConfig } from 'vitest/config';

// Only the platform-free parts are tested here: storage, config and error text.
// The calls to Supabase are tested end to end in e2e/mobile-auth.test.ts.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'] },
});
