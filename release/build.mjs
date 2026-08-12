#!/usr/bin/env node
/**
 * Build all publishable @writhq/* packages from the monorepo.
 *
 *   node release/build.mjs
 *
 * Each package is bundled with tsup (resolved from the repo root's
 * node_modules): the internal @passport/* source is inlined, while jose / zod /
 * commander / @modelcontextprotocol/sdk stay external and are declared as the
 * package's runtime dependencies. The repo's own @passport/* packages and its
 * test suite are never touched by this build.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const tsup = join(repoRoot, 'node_modules', '.bin', 'tsup');
const license = join(repoRoot, 'LICENSE');
const packages = ['sdk', 'verify', 'mcp', 'demo'];

let failed = false;
for (const pkg of packages) {
  const dir = join(here, pkg);
  process.stdout.write(`\n=== building @writhq/${pkg} (js) ===\n`);
  copyFileSync(license, join(dir, 'LICENSE'));
  const res = spawnSync(tsup, [], { cwd: dir, stdio: 'inherit' });
  if (res.status !== 0) {
    failed = true;
    process.stderr.write(`\n!! @writhq/${pkg} js build failed\n`);
  }
}

// Type declarations for the two library packages (sdk, verify).
process.stdout.write('\n=== generating declarations (sdk, verify) ===\n');
const dts = spawnSync(process.execPath, [join(here, 'dts.mjs')], { stdio: 'inherit' });
if (dts.status !== 0) {
  failed = true;
  process.stderr.write('\n!! declaration build failed\n');
}

process.exit(failed ? 1 : 0);
