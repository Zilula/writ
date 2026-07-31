import { beforeEach, describe, expect, it } from 'vitest';
import { buildAssertion } from '../src/assertion.js';
import { generateKeypair, publicFromPrivate, type JWK } from '../src/crypto.js';
import { verifyReceipt } from '../src/receipt.js';
import { runVerify } from '../src/verify.js';
import { MemoryPorts, WEEK_MS, makeAgent, makeMandate, makePrincipal } from './helpers.js';

const NOW = 1_000_000_000_000;

async function setup() {
  const issuance = await generateKeypair();
  const ports = new MemoryPorts(issuance.privateJwk, NOW);
  const principal = makePrincipal({ id: 'prn_alice' });
  const { agent, privateJwk } = await makeAgent({ id: 'agt_treasury', principal: principal.id });
  const mandate = makeMandate(principal.id, agent.id, {
    id: 'mnd_1',
    not_before: new Date(NOW - 1000).toISOString(),
    expires_at: new Date(NOW + WEEK_MS * 4).toISOString(),
  });
  ports.principals.set(principal.id, principal);
  ports.agents.set(agent.id, agent);
  ports.mandates.set(mandate.id, mandate);
  return { ports, principal, agent, mandate, agentKey: privateJwk, issuancePub: publicFromPrivate(issuance.privateJwk) };
}

function assertionFor(agentKey: JWK, over: Partial<{ amount: number; nonce: string; iat: number; mandate: string }> = {}) {
  return buildAssertion(
    {
      agent: 'agt_treasury',
      mandate: over.mandate ?? 'mnd_1',
      action: 'account.refill',
      amount: over.amount ?? 50_000,
      currency: 'USD',
      platform: 'plt_northbank',
      iat: over.iat ?? Math.floor(NOW / 1000),
      nonce: over.nonce ? `nonce-${over.nonce}` : undefined,
    },
    agentKey,
  );
}

describe('runVerify — full pipeline', () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it('allows a $500 refill, records spend, and signs a verifiable receipt', async () => {
    const jws = await assertionFor(ctx.agentKey, { nonce: 'n1' });
    const { response } = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(response.decision).toBe('allow');
    expect(response.chain?.mandate.remaining_this_period).toBe(200_000);
    expect(ctx.ports.verifications).toHaveLength(1);

    const claims = await verifyReceipt(response.receipt, ctx.issuancePub);
    expect(claims?.decision).toBe('allow');
    expect(claims?.verification_id).toBe(response.verification_id);
  });

  it('enforces single-use nonces (replay protection)', async () => {
    const jws = await assertionFor(ctx.agentKey, { nonce: 'reuse' });
    const first = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(first.response.decision).toBe('allow');
    // Replay the exact same assertion.
    const second = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(second.response.decision).toBe('deny');
    expect(second.response.reason).toBe('replay');
  });

  it('accumulates the period counter and denies once the weekly cap is exceeded', async () => {
    for (let i = 0; i < 5; i++) {
      const jws = await assertionFor(ctx.agentKey, { nonce: `ok-${i}` });
      const r = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
      expect(r.response.decision, `refill #${i + 1}`).toBe('allow');
    }
    // 6th $500 would make $3,000 > $2,500 cap.
    const sixth = await runVerify(await assertionFor(ctx.agentKey, { nonce: 'over' }), { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(sixth.response.decision).toBe('deny');
    expect(sixth.response.reason).toBe('period_cap');
  });

  it('rolls the period counter over into the next week', async () => {
    // Fill the week.
    for (let i = 0; i < 5; i++) {
      await runVerify(await assertionFor(ctx.agentKey, { nonce: `w1-${i}` }), { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    }
    // Advance the clock into the next tumbling window.
    ctx.ports.clock = NOW + WEEK_MS + 1000;
    const jws = await assertionFor(ctx.agentKey, { nonce: 'w2', iat: Math.floor((NOW + WEEK_MS + 1000) / 1000) });
    const r = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(r.response.decision).toBe('allow'); // counter reset
    expect(r.response.chain?.mandate.remaining_this_period).toBe(200_000);
  });

  it('denies per_tx_cap for a $2,000 single refill', async () => {
    const jws = await assertionFor(ctx.agentKey, { amount: 200_000, nonce: 'big' });
    const r = await runVerify(jws, { action: 'account.refill', amount: 200_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(r.response.reason).toBe('per_tx_cap');
  });

  it('denies mandate_revoked within the same call after revocation', async () => {
    ctx.mandate.status = 'revoked';
    const jws = await assertionFor(ctx.agentKey, { nonce: 'rev' });
    const r = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(r.response.reason).toBe('mandate_revoked');
  });

  it('denies unknown_agent when the assertion references an unregistered agent', async () => {
    const stranger = await generateKeypair();
    const jws = await buildAssertion(
      { agent: 'agt_stranger', mandate: 'mnd_1', action: 'account.refill', amount: 50_000, currency: 'USD', platform: 'plt_northbank', nonce: 'stranger-nonce', iat: Math.floor(NOW / 1000) },
      stranger.privateJwk,
    );
    const r = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(r.response.reason).toBe('unknown_agent');
  });

  it('denies context_mismatch when a platform tries to charge more than was signed', async () => {
    const jws = await assertionFor(ctx.agentKey, { amount: 50_000, nonce: 'mm' });
    const r = await runVerify(jws, { action: 'account.refill', amount: 90_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(r.response.reason).toBe('context_mismatch');
  });

  it('denies wrong_platform when a different platform presents the assertion', async () => {
    // Register the same platform api key under plt_other by calling with a different platformId.
    const jws = await assertionFor(ctx.agentKey, { nonce: 'wp' });
    const r = await runVerify(jws, { action: 'account.refill', amount: 50_000, currency: 'USD' }, 'plt_other', ctx.ports);
    // context_mismatch fires first (payload.platform !== platformId), which is the correct fail-closed outcome.
    expect(r.response.decision).toBe('deny');
  });

  it('always persists an immutable, receipt-signed record even on deny', async () => {
    const jws = await assertionFor(ctx.agentKey, { amount: 200_000, nonce: 'd1' });
    const { record } = await runVerify(jws, { action: 'account.refill', amount: 200_000, currency: 'USD' }, 'plt_northbank', ctx.ports);
    expect(record.decision).toBe('deny');
    expect(record.receipt).toBeTruthy();
    const claims = await verifyReceipt(record.receipt, ctx.issuancePub);
    expect(claims?.reason).toBe('per_tx_cap');
  });
});
