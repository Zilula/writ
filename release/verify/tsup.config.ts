import { defineConfig } from 'tsup';

// Bundles the platform middleware (@passport/verify) plus the sliver of
// @passport/core it references into a single self-contained ESM output. Type
// declarations are generated separately by release/dts.mjs (tsc over a vendored
// copy) to avoid rollup-plugin-dts's cross-package barrel quirks.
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
