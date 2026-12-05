import { defineConfig } from 'vitest/config';

// Providers use explicit @Inject tokens, so no decorator metadata (and no SWC) is needed.
export default defineConfig({ test: { include: ['test/**/*.test.ts', 'src/**/*.test.ts'] } });
