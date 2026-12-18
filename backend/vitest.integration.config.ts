import { defineConfig } from 'vitest/config';

// Tests that start real services in Docker. Run with: npm run test:integration
export default defineConfig({
  test: {
    include: ['{src,prisma}/**/*.int-spec.ts'],
    testTimeout: 30_000,
  },
});
