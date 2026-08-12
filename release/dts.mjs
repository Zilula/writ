/**
 * Generate self-contained .d.ts for the @writhq library packages (sdk, verify).
 *
 * tsup's dts bundler (rollup-plugin-dts) mangles cross-package barrel re-exports
 * that use `.js` extensions and point at raw `.ts` `types` entries, leaving
 * dangling imports. So we take the robust route: vendor the reachable
 * @passport/* source into a temp tree, rewrite the cross-package specifiers to
 * relative paths, and let `tsc` emit a normal (multi-file) declaration graph
 * that resolves entirely within the package's own dist/. No @writhq/* or
 * @passport/* references leak into the published types.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const tsc = join(repoRoot, 'node_modules', '.bin', 'tsc');

function rewriteSpecifiers(file, pairs) {
  let s = readFileSync(file, 'utf8');
  for (const [from, to] of pairs) s = s.split(`'${from}'`).join(`'${to}'`);
  writeFileSync(file, s);
}

/** Copy packages/core/src into <src>/core. */
function vendorCore(src) {
  cpSync(join(repoRoot, 'packages/core/src'), join(src, 'core'), { recursive: true });
}

function emit(pkg, setup) {
  const pkgDir = join(here, pkg);
  const src = join(pkgDir, '.dts-src');
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  try {
    setup(src, pkgDir);
    const res = spawnSync(
      tsc,
      [
        join(src, 'index.ts'),
        '--emitDeclarationOnly',
        '--declaration',
        '--outDir', join(pkgDir, 'dist'),
        '--rootDir', src,
        '--module', 'esnext',
        '--moduleResolution', 'bundler',
        '--target', 'es2022',
        '--strict',
        '--skipLibCheck',
        '--types', 'node',
      ],
      { cwd: pkgDir, stdio: 'inherit' },
    );
    if (res.status !== 0) throw new Error(`tsc declaration build failed for @writhq/${pkg}`);
  } finally {
    rmSync(src, { recursive: true, force: true });
  }
}

// --- @writhq/sdk : core + agent(index,keystore) -----------------------------
emit('sdk', (src, pkgDir) => {
  vendorCore(src);
  mkdirSync(join(src, 'agent'), { recursive: true });
  for (const f of ['index.ts', 'keystore.ts']) {
    cpSync(join(repoRoot, 'packages/agent/src', f), join(src, 'agent', f));
    rewriteSpecifiers(join(src, 'agent', f), [['@passport/core', '../core/index.js']]);
  }
  const entry = readFileSync(join(pkgDir, 'src/index.ts'), 'utf8')
    .split("'@passport/agent'").join("'./agent/index.js'")
    .split("'@passport/core'").join("'./core/index.js'");
  writeFileSync(join(src, 'index.ts'), entry);
});

// --- @writhq/verify : core + verify(index,client) ---------------------------
emit('verify', (src, pkgDir) => {
  vendorCore(src);
  mkdirSync(join(src, 'verify'), { recursive: true });
  for (const f of ['index.ts', 'client.ts']) {
    cpSync(join(repoRoot, 'packages/verify/src', f), join(src, 'verify', f));
    rewriteSpecifiers(join(src, 'verify', f), [['@passport/core', '../core/index.js']]);
  }
  const entry = readFileSync(join(pkgDir, 'src/index.ts'), 'utf8')
    .split("'@passport/verify'").join("'./verify/index.js'")
    .split("'@passport/core'").join("'./core/index.js'");
  writeFileSync(join(src, 'index.ts'), entry);
});

process.stdout.write('\ndeclaration builds complete (sdk, verify)\n');
