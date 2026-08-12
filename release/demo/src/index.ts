/**
 * @writhq/demo — the Writ end-to-end demo & acceptance CLI.
 *
 *   npx @writhq/demo              run the full KYA flow against the live sandbox
 *   npx @writhq/demo live         (explicit) same as the default
 *   npx @writhq/demo local        spin up both services from a repo checkout, run
 *   npx @writhq/demo --json       machine-readable output
 *
 * The flow acts as BOTH the principal (onboard + sandbox KYC + register agent +
 * issue/revoke mandate) and the agent (sign assertions), driving real HTTP
 * through the demo brokerage's gated /api/refill and the real requireKYA
 * middleware. It is fully self-contained (creates its own principal/agent/
 * mandate each run) and exits non-zero if any expected outcome fails.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildAssertion, generateKeypair, publicFromPrivate, verifyReceipt, type JWK } from '@passport/core';

// --- defaults -------------------------------------------------------------
const PASSPORT_DEFAULT = 'https://passport-production-f136.up.railway.app';
const NORTHBANK_DEFAULT = 'https://northbank-production.up.railway.app';
const PLATFORM_DEFAULT = 'plt_northbank';
const LOCAL_PASSPORT = 'http://localhost:3000';
const LOCAL_NORTHBANK = 'http://localhost:3100';
const VERSION = '0.1.0';

// --- tiny colour helpers (suppressed under --json / non-TTY) ---------------
let COLOR = true;
const c = (code: string, s: string) => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s: string) => c('1', s);
const dim = (s: string) => c('90', s);
const green = (s: string) => c('32', s);
const red = (s: string) => c('31', s);
const cyan = (s: string) => c('36', s);
const money = (m: number) => `$${(m / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

// --- options --------------------------------------------------------------
interface Options {
  command: 'live' | 'local' | 'help' | 'version';
  passport: string;
  northbank: string;
  platform: string;
  json: boolean;
  timeoutMs: number;
}

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    command: 'live',
    passport: process.env.PASSPORT_URL ?? PASSPORT_DEFAULT,
    northbank: process.env.NORTHBANK_URL ?? NORTHBANK_DEFAULT,
    platform: process.env.NORTHBANK_PLATFORM_ID ?? PLATFORM_DEFAULT,
    json: false,
    timeoutMs: 120_000,
  };
  let commandSet = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case 'live':
      case 'local':
        opts.command = a;
        commandSet = true;
        break;
      case 'help':
      case '--help':
      case '-h':
        opts.command = 'help';
        commandSet = true;
        break;
      case '--version':
      case '-v':
        opts.command = 'version';
        commandSet = true;
        break;
      case '--json':
        opts.json = true;
        break;
      case '--passport':
        opts.passport = argv[++i] ?? opts.passport;
        break;
      case '--northbank':
        opts.northbank = argv[++i] ?? opts.northbank;
        break;
      case '--platform':
        opts.platform = argv[++i] ?? opts.platform;
        break;
      case '--timeout':
        opts.timeoutMs = (Number(argv[++i]) || 120) * 1000;
        break;
      default:
        if (a && a.startsWith('--passport=')) opts.passport = a.slice('--passport='.length);
        else if (a && a.startsWith('--northbank=')) opts.northbank = a.slice('--northbank='.length);
        else if (a && a.startsWith('--platform=')) opts.platform = a.slice('--platform='.length);
        else if (a && !commandSet && !a.startsWith('-')) {
          // unknown positional — ignore, keep default command
        }
    }
  }
  return opts;
}

function stripSlash(u: string): string {
  return u.replace(/\/$/, '');
}

// --- result model ---------------------------------------------------------
interface Check {
  name: string;
  ok: boolean;
  detail: string;
}
interface RunResult {
  ok: boolean;
  mode: 'live' | 'local';
  target: { passport: string; northbank: string; platform: string };
  passed: number;
  failed: number;
  total: number;
  checks: Check[];
  ids: { principal?: string; agent?: string; mandate?: string };
  balance_minor?: number;
  error?: string;
}

// --- the acceptance flow --------------------------------------------------
async function runAcceptance(opts: Options, mode: 'live' | 'local'): Promise<RunResult> {
  const PASSPORT = stripSlash(opts.passport);
  const NORTHBANK = stripSlash(opts.northbank);
  const PLATFORM = opts.platform;
  const checks: Check[] = [];
  const ids: RunResult['ids'] = {};
  let balance_minor: number | undefined;

  const log = (s = '') => {
    if (!opts.json) console.log(s);
  };
  const step = (title: string) => log(`\n${bold(cyan('▸ ' + title))}`);
  const kv = (k: string, v: string) => log(`  ${dim(k.padEnd(20))}${v}`);
  const expect = (name: string, ok: boolean, detail: string) => {
    checks.push({ name, ok, detail });
    if (!opts.json) log(`  [${ok ? green('PASS') : red('FAIL')}] ${name} ${dim(detail)}`);
  };

  async function api(path: string, init: RequestInit & { token?: string } = {}) {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(init.headers as Record<string, string>) };
    if (init.token) headers.authorization = `Bearer ${init.token}`;
    const res = await fetch(`${PASSPORT}${path}`, { ...init, headers });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body: body as Record<string, unknown> };
  }

  async function refill(agent: { id: string; key: JWK }, mandate: string, dollars: number) {
    const amount = Math.round(dollars * 100);
    const assertion = await buildAssertion(
      { agent: agent.id, mandate, action: 'account.refill', amount, currency: 'USD', platform: PLATFORM },
      agent.key,
    );
    const res = await fetch(`${NORTHBANK}/api/refill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-passport': assertion },
      body: JSON.stringify({ amount_minor: amount }),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, body, assertion };
  }

  // 1 — Principal onboards + sandbox KYC.
  step('1 · Principal onboards (sandbox KYC)');
  const created = await api('/v1/principals', {
    method: 'POST',
    body: JSON.stringify({ name: 'Alice Chen', country: 'US', accredited: true, kyc: { sandboxOutcome: 'verified' } }),
  });
  const principalId = created.body.id as string;
  const principalSecret = created.body.secret as string;
  ids.principal = principalId;
  kv('principal', principalId ?? '(none)');
  kv('kyc', `${green(String(created.body.kyc))}  accredited=${created.body.accredited}`);
  expect('principal KYC verified', created.body.kyc === 'verified', `(${principalId})`);

  // 2 — Register agent.
  step('2 · Register agent treasury-bot');
  const kp = await generateKeypair();
  const reg = await api('/v1/agents', {
    method: 'POST',
    token: principalSecret,
    body: JSON.stringify({ name: 'treasury-bot', runtime: 'claude-code', public_jwk: kp.publicJwk }),
  });
  const agentId = reg.body.id as string;
  const agent = { id: agentId, key: kp.privateJwk };
  ids.agent = agentId;
  kv('agent', agentId ?? '(none)');
  kv('runtime', 'claude-code');
  expect('agent registered', reg.status === 201 && Boolean(agentId), `(${agentId})`);

  // 3 — Issue mandate.
  step('3 · Issue mandate ($1,000/tx · $2,500/week @ Northbank)');
  const mand = await api('/v1/mandates', {
    method: 'POST',
    token: principalSecret,
    body: JSON.stringify({
      agent: agentId,
      scopes: [{ action: 'account.refill', max_amount_per_tx: 100_000, max_amount_per_period: 250_000, period: 'week', currency: 'USD', platforms: [PLATFORM], purpose: 'trading-capital' }],
    }),
  });
  const mandateId = mand.body.id as string;
  ids.mandate = mandateId;
  kv('mandate', mandateId ?? '(none)');
  kv('issuer_sig', `${String(mand.body.issuer_sig).slice(0, 32)}… ${dim('(JWS)')}`);
  expect('mandate issued & signed', mand.status === 201 && Boolean(mand.body.issuer_sig), `(${mandateId})`);

  const jwks = await api('/v1/issuer/jwks');
  const passportPub = ((jwks.body.keys as JWK[]) ?? [])[0] as JWK | undefined;

  // 4 — $500 refill → ALLOW.
  step('4 · Agent refills $500  →  expect ALLOW');
  const r1 = await refill(agent, mandateId, 500);
  const chain1 = r1.body.chain as { principal?: Record<string, unknown>; agent?: Record<string, unknown>; mandate?: { remaining_this_period: number } } | null;
  balance_minor = r1.body.balance_minor as number;
  kv('http', String(r1.status));
  kv('decision', `${green(String(r1.body.decision))}  reason=${r1.body.reason}`);
  kv('balance', typeof balance_minor === 'number' ? money(balance_minor) : '—');
  kv('remaining/wk', chain1?.mandate ? money(chain1.mandate.remaining_this_period) : '—');
  kv('resolved chain', JSON.stringify({ principal: chain1?.principal, agent: chain1?.agent }));
  kv('countersigned', String(r1.body.countersigned));
  const receiptClaims = passportPub ? await verifyReceipt(r1.body.receipt as string, passportPub) : null;
  kv('receipt', receiptClaims ? `${green('verified')} against issuer key (${String(r1.body.verification_id)})` : red('unverified'));
  expect('$500 refill ALLOW', r1.status === 200 && r1.body.decision === 'allow', typeof balance_minor === 'number' ? `balance now ${money(balance_minor)}` : '');
  expect('receipt signature verifies', Boolean(receiptClaims) && receiptClaims?.decision === 'allow', '(EdDSA JWS by issuance key)');
  expect('verification co-signed (both sides)', r1.body.countersigned === true, '(SPEC §5)');

  // 4b — Replay → DENY.
  step('4b · Replay the same signed assertion  →  expect DENY replay');
  const replay = await fetch(`${NORTHBANK}/api/refill`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-passport': r1.assertion },
    body: JSON.stringify({ amount_minor: 50_000 }),
  });
  const replayBody = (await replay.json().catch(() => ({}))) as Record<string, unknown>;
  kv('http', String(replay.status));
  kv('reason', String(replayBody.reason));
  expect('replay blocked (single-use nonce)', replay.status !== 200 && replayBody.reason === 'replay', `(${replayBody.reason})`);

  // 5 — $2,000 → DENY per_tx_cap.
  step('5 · Agent attempts $2,000  →  expect DENY per_tx_cap');
  const r2 = await refill(agent, mandateId, 2000);
  kv('http', String(r2.status));
  kv('reason', red(String(r2.body.reason)));
  expect('$2,000 refill DENY per_tx_cap', r2.status !== 200 && r2.body.reason === 'per_tx_cap', `(${r2.body.reason})`);

  // 6 — Weekly cap.
  step('6 · More $500 refills until the $2,500/week cap trips  →  expect period_cap');
  let cumulative = 500;
  let periodDenied = false;
  for (let i = 0; i < 6 && !periodDenied; i++) {
    const r = await refill(agent, mandateId, 500);
    if (r.status === 200 && r.body.decision === 'allow') {
      cumulative += 500;
      const rem = (r.body.chain as { mandate?: { remaining_this_period: number } })?.mandate?.remaining_this_period ?? 0;
      log(`  ${dim('refill →')} ${green('ALLOW')}  cumulative ${money(cumulative * 100)}  remaining ${money(rem)}`);
    } else {
      periodDenied = r.body.reason === 'period_cap';
      log(`  ${dim('refill →')} ${red('DENY')}  reason=${r.body.reason}  (cumulative was ${money(cumulative * 100)} of $2,500)`);
    }
  }
  expect('weekly cap enforced (period_cap)', periodDenied, `(spent ${money(cumulative * 100)} then denied)`);

  // 7 — Revoke → DENY mandate_revoked.
  step('7 · Principal revokes the mandate  →  expect DENY mandate_revoked');
  const rev = await api(`/v1/mandates/${mandateId}/revoke`, { method: 'POST', token: principalSecret });
  kv('revoke', String(rev.body.status));
  const r3 = await refill(agent, mandateId, 500);
  kv('http', String(r3.status));
  kv('reason', red(String(r3.body.reason)));
  expect('revocation is live (mandate_revoked)', r3.body.reason === 'mandate_revoked', `(${r3.body.reason})`);

  // 8 — Anonymous → 403 KYA required.
  step('8 · Anonymous agent (no X-Passport)  →  expect 403 KYA required');
  const anon = await fetch(`${NORTHBANK}/api/refill`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount_minor: 50_000 }) });
  const anonBody = (await anon.json().catch(() => ({}))) as Record<string, unknown>;
  kv('http', String(anon.status));
  kv('error', String(anonBody.error));
  kv('onboarding', String(anonBody.onboarding_url));
  expect('anonymous blocked (403 KYA required)', anon.status === 403 && anonBody.error === 'KYA required', `→ ${anonBody.onboarding_url}`);

  const passed = checks.filter((x) => x.ok).length;
  const failed = checks.length - passed;
  return {
    ok: failed === 0,
    mode,
    target: { passport: PASSPORT, northbank: NORTHBANK, platform: PLATFORM },
    passed,
    failed,
    total: checks.length,
    checks,
    ids,
    balance_minor,
  };
}

// --- banner + summary printing --------------------------------------------
function banner(opts: Options, mode: 'live' | 'local') {
  if (opts.json) return;
  const bar = dim('─'.repeat(70));
  console.log(bold('  Writ') + dim(' — KYA (Know Your Agent) acceptance demo'));
  console.log(dim('  Give your agents authority they can prove.'));
  console.log(bar);
  console.log(`  ${dim('mode')}      ${mode === 'live' ? 'live sandbox' : 'local (repo services)'}`);
  console.log(`  ${dim('passport')}  ${stripSlash(opts.passport)}`);
  console.log(`  ${dim('northbank')} ${stripSlash(opts.northbank)}`);
  console.log(bar);
}

function printSummary(result: RunResult, opts: Options) {
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const bar = dim('═'.repeat(70));
  console.log('\n' + bar);
  console.log(
    `${bold('Result:')} ${green(result.passed + ' passed')}${result.failed ? ', ' + red(result.failed + ' failed') : ''} of ${result.total}`,
  );
  if (result.ids.principal) {
    console.log(dim(`Principal ${result.ids.principal} · agent ${result.ids.agent} · mandate ${result.ids.mandate}`));
  }
  console.log(dim(`View the decision log: ${result.target.passport}/platform  (key plt_sk_northbank_dev)`));
  console.log(bar + '\n');
}

// --- local mode: spin up the repo services --------------------------------
function findRepoRoot(start: string): string | null {
  let dir = start;
  for (let i = 0; i < 20; i++) {
    if (
      existsSync(join(dir, 'apps', 'passport', 'package.json')) &&
      existsSync(join(dir, 'apps', 'northbank', 'package.json')) &&
      existsSync(join(dir, 'scripts', 'demo.ts'))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

async function waitForServers(passport: string, northbank: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const p = await fetch(`${passport}/v1/health`).then((r) => r.ok).catch(() => false);
    const n = await fetch(`${northbank}/api/account`).then((r) => r.ok).catch(() => false);
    if (p && n) return true;
    await new Promise((r) => setTimeout(r, 750));
  }
  return false;
}

async function runLocal(opts: Options): Promise<number> {
  const root = findRepoRoot(process.cwd());
  if (!root) {
    if (opts.json) {
      console.log(JSON.stringify({ ok: false, mode: 'local', error: 'not_in_repo' }, null, 2));
    } else {
      console.error(red('\n  `local` requires a Writ repo checkout.'));
      console.error('  It spins up the passport + Northbank services from the repo, which are');
      console.error('  not part of this package. Options:\n');
      console.error('    • clone the repo and run from inside it:');
      console.error(dim('        git clone https://github.com/Zilula/writ && cd writ && npm install'));
      console.error(dim('        npx @writhq/demo local'));
      console.error('    • or just test against the live sandbox (no checkout needed):');
      console.error(dim('        npx @writhq/demo\n'));
    }
    return 2;
  }

  // Point the run at the local services.
  opts.passport = LOCAL_PASSPORT;
  opts.northbank = LOCAL_NORTHBANK;
  banner(opts, 'local');
  if (!opts.json) console.log(dim(`  starting services from ${root} …`));

  const child = spawn('npm', ['run', 'dev'], {
    cwd: root,
    detached: true,
    stdio: opts.json ? 'ignore' : ['ignore', 'ignore', 'ignore'],
    env: { ...process.env, PASSPORT_PORT: '3000', NORTHBANK_PORT: '3100' },
  });
  child.unref?.();

  const teardown = () => {
    try {
      if (child.pid) process.kill(-child.pid, 'SIGTERM');
    } catch {
      /* already gone */
    }
  };
  process.on('SIGINT', () => {
    teardown();
    process.exit(130);
  });

  try {
    const up = await waitForServers(LOCAL_PASSPORT, LOCAL_NORTHBANK, opts.timeoutMs);
    if (!up) {
      if (opts.json) console.log(JSON.stringify({ ok: false, mode: 'local', error: 'servers_did_not_start' }, null, 2));
      else console.error(red(`\n  Services did not come up within ${opts.timeoutMs / 1000}s. Is ${LOCAL_PASSPORT} / ${LOCAL_NORTHBANK} free?`));
      return 1;
    }
    const result = await runAcceptance(opts, 'local');
    printSummary(result, opts);
    return result.ok ? 0 : 1;
  } finally {
    teardown();
    // give the process group a moment to exit before the CLI returns
    await new Promise((r) => setTimeout(r, 400));
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

// --- help -----------------------------------------------------------------
function printHelp() {
  console.log(`
${bold('writ-demo')} — Writ KYA end-to-end demo & acceptance CLI

${bold('Usage')}
  npx @writhq/demo [command] [options]

${bold('Commands')}
  live            Run the full flow against the live sandbox (default)
  local           Spin up the passport + Northbank services from a repo
                  checkout, run the flow, then tear them down
  help            Show this help
  version         Print the version

${bold('Options')}
  --passport <url>    Passport base URL   (default: live sandbox / $PASSPORT_URL)
  --northbank <url>   Northbank base URL  (default: live sandbox / $NORTHBANK_URL)
  --platform <id>     Platform id         (default: plt_northbank)
  --json              Machine-readable JSON output
  --timeout <sec>     Startup timeout for local mode (default: 120)
  -h, --help          Show this help
  -v, --version       Print the version

${bold('Examples')}
  npx @writhq/demo                       # against the live sandbox
  npx @writhq/demo --json                # JSON result for CI
  npx @writhq/demo local                 # from a repo checkout
  npx @writhq/demo --passport https://my-passport.example.com

Docs: https://agent-passport-5y8.pages.dev   ·   Home: https://writhq.com
`);
}

// --- main -----------------------------------------------------------------
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.json || !process.stdout.isTTY) COLOR = false;

  if (opts.command === 'help') {
    printHelp();
    return 0;
  }
  if (opts.command === 'version') {
    console.log(VERSION);
    return 0;
  }
  if (opts.command === 'local') {
    return runLocal(opts);
  }

  // live (default)
  banner(opts, 'live');
  try {
    const result = await runAcceptance(opts, 'live');
    printSummary(result, opts);
    return result.ok ? 0 : 1;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (opts.json) {
      console.log(JSON.stringify({ ok: false, mode: 'live', error: message }, null, 2));
    } else {
      console.error(red(`\n  demo error: ${message}`));
      console.error(dim(`  target: ${stripSlash(opts.passport)} / ${stripSlash(opts.northbank)}`));
    }
    return 1;
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
