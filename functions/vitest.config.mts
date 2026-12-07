import { defineConfig } from 'vitest/config';

// Unit tests for Cloud Functions, run from the repository root with `npm run test:functions`.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['src/**/*.spec.ts'],
    environment: 'node',
  },
});
