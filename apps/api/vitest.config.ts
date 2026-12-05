import { defineConfig } from 'vitest/config';

// Providers use explicit @Inject tokens, so no decorator metadata (and no SWC) is needed.
// Test files share one database, so they run one after another.
export default defineConfig({ test: { include: ['test/**/*.test.ts', 'src/**/*.test.ts'], fileParallelism: false } });
