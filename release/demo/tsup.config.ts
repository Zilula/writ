import { defineConfig } from 'tsup';

// Bundles the demo CLI + the core primitives it uses (assertion signing,
// keypair generation, receipt verification) into one executable ESM file.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  dts: false,
  clean: true,
  treeshake: true,
  sourcemap: false,
  target: 'node20',
  external: ['jose', 'zod'],
  banner: { js: '#!/usr/bin/env node' },
});
