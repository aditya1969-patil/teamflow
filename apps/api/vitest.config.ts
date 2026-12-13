import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  resolve: { alias: { '@teamflow/shared': path.resolve(dir, '../../packages/shared/src/index.ts') } },
  // Each suite boots its own in-memory mongod; run files sequentially so parallel mongod boots cannot collide.
  test: { environment: 'node', testTimeout: 60000, hookTimeout: 60000, pool: 'forks', fileParallelism: false },
});
