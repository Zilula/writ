import { defineConfig } from 'tsup';

// Bundles the agent runtime (@passport/agent) and the core domain logic
// (@passport/core) into a single self-contained ESM output. jose + zod stay
// external (declared as runtime dependencies). Type declarations are generated
// separately by release/dts.mjs (tsc over a vendored copy).
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  dts: false,
  clean: true,
  treeshake: true,
  sourcemap: false,
  target: 'node20',
  external: ['jose', 'zod'],
});
