import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    silent: false,
    include: ['e2e/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 60_000,
    // On a Mac the tests compete for the frontmost app, so they take turns.
    maxWorkers: process.platform === 'darwin' ? 1 : 3,
  },
});
