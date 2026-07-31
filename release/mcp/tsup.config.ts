import { defineConfig } from 'tsup';

// Bundles the MCP server + the agent runtime + core into one executable ESM
// file. The MCP SDK, jose, and zod stay external (declared dependencies).
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  dts: false,
  clean: true,
  treeshake: true,
  sourcemap: false,
  target: 'node20',
  external: ['@modelcontextprotocol/sdk', 'jose', 'zod'],
  banner: { js: '#!/usr/bin/env node' },
});
