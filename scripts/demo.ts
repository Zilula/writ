/**
 * Writ — end-to-end demo & acceptance test (SPEC §6).
 *
 * Runs headless against the running dev servers (`npm run dev`). Acts as the
 * principal (onboard + KYC + register agent + issue/revoke mandate) AND as the
 * agent (sign assertions), driving real HTTP through Northbank's gated
 * `/api/refill` and the real requireKYA middleware. Prints a readable transcript
 * and exits non-zero if any expected outcome fails.
 */
import {
  buildAssertion,
  generateKeypair,
  publicFromPrivate,
  verifyReceipt,
  type JWK,
} from '@passport/core';

const PASSPORT = (process.env.PASSPORT_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const NORTHBANK = (process.env.NORTHBANK_URL ?? 'http://localhost:3100').replace(/\/$/, '');
const PLATFORM = process.env.NORTHBANK_PLATFORM_ID ?? 'plt_northbank';

// --- tiny pretty-printer --------------------------------------------------
const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m', blue: '\x1b[34m', cyan: '\x1b[36m', gray: '\x1b[90m',
};
const money = (m: number) => `$${(m / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
function line(char = '─', n = 68) { return C.gray + char.repeat(n) + C.reset; }
function step(title: string) { console.log(`\n${C.bold}${C.cyan}▸ ${title}${C.reset}`); }
function kv(k: string, v: string) { console.log(`  ${C.gray}${k.padEnd(20)}${C.reset}${v}`); }

interface Check { name: string; ok: boolean; detail: string; }
const checks: Check[] = [];
function expect(name: string, ok: boolean, detail: string) {
  checks.push({ name, ok, detail });
  const badge = ok ? `${C.green}PASS${C.reset}` : `${C.red}FAIL${C.reset}`;
  console.log(`  [${badge}] ${name} ${C.gray}${detail}${C.reset}`);
}

async function api(path: string, init: RequestInit & { token?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(init.headers as Record<string, string>) };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const res = await fetch(`${PASSPORT}${path}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body: body as Record<string, unknown> };
}

async function waitForServers() {
  step('Waiting for dev servers');
  for (let i = 0; i < 40; i++) {
    try {
      const p = await fetch(`${PASSPORT}/v1/health`).then((r) => r.ok).catch(() => false);
      const n = await fetch(`${NORTHBANK}/api/account`).then((r) => r.ok).catch(() => false);
      if (p && n) { kv('passport', `${C.green}up${C.reset} ${PASSPORT}`); kv('northbank', `${C.green}up${C.reset} ${NORTHBANK}`); return; }
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.error(`\n${C.red}Servers not reachable.${C.reset} Start them first:  ${C.bold}npm run dev${C.reset}\n`);
  process.exit(1);
}

// Agent assertion + present to Northbank.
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

async function main() {
  console.log(`${C.bold}Writ — Northbank Sandbox demo${C.reset}`);
  console.log(line('═'));
  await waitForServers();

  // 1 — Principal onboards + sandbox KYC.
  step('1 · Principal onboards (sandbox KYC)');
  const created = await api('/v1/principals', {
    method: 'POST',
    body: JSON.stringify({ name: 'Alice Chen', country: 'US', accredited: true, kyc: { sandboxOutcome: 'verified' } }),
  });
  const principalId = created.body.id as string;
  const principalSecret = created.body.secret as string;
  kv('principal', principalId);
  kv('kyc', `${C.green}${created.body.kyc}${C.reset}  accredited=${created.body.accredited}`);
  expect('principal KYC verified', created.body.kyc === 'verified', `(${principalId})`);

  // 2 — Register agent (principal registers the agent's public key).
  step('2 · Register agent treasury-bot');
  const kp = await generateKeypair();
  const reg = await api('/v1/agents', {
    method: 'POST', token: principalSecret,
    body: JSON.stringify({ name: 'treasury-bot', runtime: 'claude-code', public_jwk: kp.publicJwk }),
  });
  const agentId = reg.body.id as string;
  const agent = { id: agentId, key: kp.privateJwk };
  kv('agent', agentId);
  kv('runtime', 'claude-code');
  expect('agent registered', reg.status === 201 && Boolean(agentId), `(${agentId})`);

  // 3 — Issue mandate: account.refill ≤ $1,000/tx, ≤ $2,500/week at Northbank.
  step('3 · Issue mandate ($1,000/tx · $2,500/week @ Northbank)');
  const mand = await api('/v1/mandates', {
    method: 'POST', token: principalSecret,
    body: JSON.stringify({
      agent: agentId,
      scopes: [{ action: 'account.refill', max_amount_per_tx: 100_000, max_amount_per_period: 250_000, period: 'week', currency: 'USD', platforms: [PLATFORM], purpose: 'trading-capital' }],
    }),
  });
  const mandateId = mand.body.id as string;
  kv('mandate', mandateId);
  kv('issuer_sig', `${String(mand.body.issuer_sig).slice(0, 32)}… ${C.gray}(JWS)${C.reset}`);
  expect('mandate issued & signed', mand.status === 201 && Boolean(mand.body.issuer_sig), `(${mandateId})`);

  const issuerPub = publicFromPrivate(kp.privateJwk); // placeholder; real key fetched below
  const jwks = await api('/v1/issuer/jwks');
  const passportPub = (jwks.body.keys as JWK[])[0] as JWK;
  void issuerPub;

  // 4 — $500 refill → ALLOW, receipt shows the resolved chain.
  step('4 · Agent refills $500  →  expect ALLOW');
  const r1 = await refill(agent, mandateId, 500);
  const chain1 = r1.body.chain as { principal?: Record<string, unknown>; agent?: Record<string, unknown>; mandate?: { remaining_this_period: number } } | null;
  kv('http', String(r1.status));
  kv('decision', `${C.green}${r1.body.decision}${C.reset}  reason=${r1.body.reason}`);
  kv('balance', money(r1.body.balance_minor as number));
  kv('remaining/wk', chain1?.mandate ? money(chain1.mandate.remaining_this_period) : '—');
  kv('resolved chain', JSON.stringify({ principal: chain1?.principal, agent: chain1?.agent }));
  kv('countersigned', String(r1.body.countersigned));
  const receiptClaims = await verifyReceipt(r1.body.receipt as string, passportPub);
  kv('receipt', receiptClaims ? `${C.green}verified${C.reset} against issuer key (${(r1.body.verification_id as string)})` : `${C.red}INVALID${C.reset}`);
  expect('$500 refill ALLOW', r1.status === 200 && r1.body.decision === 'allow', `balance now ${money(r1.body.balance_minor as number)}`);
  expect('receipt signature verifies', Boolean(receiptClaims) && receiptClaims?.decision === 'allow', '(EdDSA JWS by issuance key)');
  expect('verification co-signed (both sides)', r1.body.countersigned === true, '(SPEC §5)');

  // 4b — Replay the exact same assertion → DENY replay.
  step('4b · Replay the same signed assertion  →  expect DENY replay');
  const replay = await fetch(`${NORTHBANK}/api/refill`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-passport': r1.assertion }, body: JSON.stringify({ amount_minor: 50_000 }),
  });
  const replayBody = (await replay.json().catch(() => ({}))) as Record<string, unknown>;
  kv('http', String(replay.status));
  kv('reason', String(replayBody.reason));
  expect('replay blocked (single-use nonce)', replay.status !== 200 && replayBody.reason === 'replay', `(${replayBody.reason})`);

  // 5 — $2,000 refill → DENY per_tx_cap.
  step('5 · Agent attempts $2,000  →  expect DENY per_tx_cap');
  const r2 = await refill(agent, mandateId, 2000);
  kv('http', String(r2.status));
  kv('reason', `${C.red}${r2.body.reason}${C.reset}`);
  expect('$2,000 refill DENY per_tx_cap', r2.status !== 200 && r2.body.reason === 'per_tx_cap', `(${r2.body.reason})`);

  // 6 — Fill the weekly cap with more $500s, then the next $500 → DENY period_cap.
  step('6 · More $500 refills until the $2,500/week cap trips  →  expect period_cap');
  let cumulative = 500; // from step 4
  let periodDenied = false;
  for (let i = 0; i < 6 && !periodDenied; i++) {
    const r = await refill(agent, mandateId, 500);
    if (r.status === 200 && r.body.decision === 'allow') {
      cumulative += 500;
      const rem = (r.body.chain as { mandate?: { remaining_this_period: number } })?.mandate?.remaining_this_period ?? 0;
      console.log(`  ${C.gray}refill →${C.reset} ${C.green}ALLOW${C.reset}  cumulative ${money(cumulative * 100)}  remaining ${money(rem)}`);
    } else {
      periodDenied = r.body.reason === 'period_cap';
      console.log(`  ${C.gray}refill →${C.reset} ${C.red}DENY${C.reset}  reason=${r.body.reason}  (cumulative was ${money(cumulative * 100)} of $2,500)`);
    }
  }
  expect('weekly cap enforced (period_cap)', periodDenied, `(spent ${money(cumulative * 100)} then denied)`);

  // 7 — Revoke the mandate → next attempt DENY mandate_revoked.
  step('7 · Principal revokes the mandate  →  expect DENY mandate_revoked');
  const rev = await api(`/v1/mandates/${mandateId}/revoke`, { method: 'POST', token: principalSecret });
  kv('revoke', `${rev.body.status}`);
  const r3 = await refill(agent, mandateId, 500);
  kv('http', String(r3.status));
  kv('reason', `${C.red}${r3.body.reason}${C.reset}`);
  expect('revocation is live (mandate_revoked)', r3.body.reason === 'mandate_revoked', `(${r3.body.reason})`);

  // 8 — No passport header → 403 KYA required.
  step('8 · Anonymous agent (no X-Passport)  →  expect 403 KYA required');
  const anon = await fetch(`${NORTHBANK}/api/refill`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount_minor: 50_000 }) });
  const anonBody = (await anon.json().catch(() => ({}))) as Record<string, unknown>;
  kv('http', String(anon.status));
  kv('error', String(anonBody.error));
  kv('onboarding', String(anonBody.onboarding_url));
  expect('anonymous blocked (403 KYA required)', anon.status === 403 && anonBody.error === 'KYA required', `→ ${anonBody.onboarding_url}`);

  // Summary.
  console.log(`\n${line('═')}`);
  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;
  console.log(`${C.bold}Result:${C.reset} ${C.green}${passed} passed${C.reset}${failed ? `, ${C.red}${failed} failed${C.reset}` : ''} of ${checks.length}`);
  console.log(`${C.gray}Principal ${principalId} · agent ${agentId} · mandate ${mandateId}${C.reset}`);
  console.log(`${C.gray}View the decision log: ${PASSPORT}/platform  (key plt_sk_northbank_dev)${C.reset}`);
  console.log(line('═') + '\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => { console.error(`${C.red}demo error:${C.reset}`, err); process.exit(1); });
