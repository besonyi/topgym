import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    // The test files share one database.
    fileParallelism: false,
    globalSetup: ['./test/global-setup.ts'],
  },
});
