/**
 * Provision the INTERACTIVE demo so the MCP tools / CLI work out of the box.
 * Creates a KYC'd principal, registers the agent SDK's local keypair, issues the
 * Northbank mandate, and wires the agent's context. After this:
 *
 *   passport-agent refill --amount 500        # CLI
 *   (or the passport_refill_demo MCP tool in Claude Code)
 *
 * The headless acceptance test (`npm run demo`) is self-contained and does NOT
 * need this — seed is only for hands-on driving.
 */
import { PassportAgent } from '@passport/agent';

const PASSPORT = (process.env.PASSPORT_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const NORTHBANK = (process.env.NORTHBANK_URL ?? 'http://localhost:3100').replace(/\/$/, '');
const PLATFORM = process.env.NORTHBANK_PLATFORM_ID ?? 'plt_northbank';

async function waitUp() {
  for (let i = 0; i < 40; i++) {
    const p = await fetch(`${PASSPORT}/v1/health`).then((r) => r.ok).catch(() => false);
    const n = await fetch(`${NORTHBANK}/api/account`).then((r) => r.ok).catch(() => false);
    if (p && n) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`servers not reachable — run \`npm run dev\` first (${PASSPORT}, ${NORTHBANK})`);
}

async function main() {
  await waitUp();

  // Principal + sandbox KYC.
  const created = await fetch(`${PASSPORT}/v1/principals`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Alice Chen', country: 'US', accredited: true, kyc: { sandboxOutcome: 'verified' } }),
  }).then((r) => r.json());
  const principalId = created.id as string;
  const secret = created.secret as string;

  // Agent SDK: load/create local keypair, register its PUBLIC key under the principal.
  const agent = await PassportAgent.load({ passportUrl: PASSPORT, name: 'treasury-bot', runtime: 'claude-code' });
  const reg = await fetch(`${PASSPORT}/v1/agents`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
    body: JSON.stringify({ name: 'treasury-bot', runtime: 'claude-code', public_jwk: agent.publicJwk }),
  }).then((r) => r.json());
  agent.setAgentId(reg.id as string);

  // Mandate: account.refill ≤ $1,000/tx, ≤ $2,500/week @ Northbank.
  const mandate = await fetch(`${PASSPORT}/v1/mandates`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` },
    body: JSON.stringify({
      agent: reg.id,
      scopes: [{ action: 'account.refill', max_amount_per_tx: 100_000, max_amount_per_period: 250_000, period: 'week', currency: 'USD', platforms: [PLATFORM], purpose: 'trading-capital' }],
    }),
  }).then((r) => r.json());

  agent.setContext({ mandate: mandate.id, platform: PLATFORM });

  console.log('\nInteractive demo provisioned:\n');
  console.log(`  principal   ${principalId}`);
  console.log(`  secret      ${secret}   (dashboard login: ${PASSPORT}/principal)`);
  console.log(`  agent       ${reg.id}`);
  console.log(`  mandate     ${mandate.id}   ($1,000/tx · $2,500/week @ ${PLATFORM})`);
  console.log('\nTry it:\n');
  console.log('  npm run cli -w @passport/agent -- refill --amount 500      # ALLOW');
  console.log('  npm run cli -w @passport/agent -- refill --amount 2000     # DENY per_tx_cap');
  console.log('  ...or the passport_refill_demo MCP tool inside Claude Code.\n');
}

main().catch((err) => { console.error('seed error:', err instanceof Error ? err.message : err); process.exit(1); });
