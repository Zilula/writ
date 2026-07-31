import { describe, expect, it } from 'vitest';
import { evaluate, type EvaluateInput } from '../src/evaluate.js';
import type { AssertionPayload, VerifyContext } from '../src/schema.js';
import { defaultScope, makeMandate, makePrincipal } from './helpers.js';
import { newId } from '../src/ids.js';

const PLATFORM = 'plt_northbank';
const NOW = 1_000_000_000_000; // fixed ms epoch

function baseInput(over: Partial<EvaluateInput> = {}): EvaluateInput {
  const principal = makePrincipal({ id: 'prn_alice' });
  const agent = {
    id: 'agt_treasury',
    principal: principal.id,
    name: 'treasury-bot',
    runtime: 'claude-code',
    publicJwk: { kty: 'OKP', crv: 'Ed25519', x: 'stub' },
    status: 'active' as const,
  };
  const mandate = makeMandate(principal.id, agent.id, {
    id: 'mnd_1',
    not_before: new Date(NOW - 1000).toISOString(),
    expires_at: new Date(NOW + 1_000_000).toISOString(),
  });
  const payload: AssertionPayload = {
    agent: agent.id,
    mandate: mandate.id,
    action: 'account.refill',
    amount: 50_000,
    currency: 'USD',
    platform: PLATFORM,
    nonce: newId('non'),
    iat: Math.floor(NOW / 1000),
  };
  const context: VerifyContext = { action: 'account.refill', amount: 50_000, currency: 'USD' };
  return {
    payload,
    context,
    platformId: PLATFORM,
    now: NOW,
    agent,
    mandate,
    principal,
    sigValid: true,
    nonceUsed: false,
    periodSpentMinor: 0,
    sanctionsClear: true,
    ...over,
  };
}

describe('evaluate — allow path', () => {
  it('allows a valid $500 refill and reports remaining', () => {
    const r = evaluate(baseInput());
    expect(r.decision).toBe('allow');
    expect(r.reason).toBe('ok');
    expect(r.chain?.mandate.remaining_this_period).toBe(200_000); // 2500 - 500
    expect(r.chain?.principal).toEqual({ type: 'individual', country: 'US', kyc: 'verified', accredited: true });
    expect(r.chain?.agent).toEqual({ id: 'agt_treasury', name: 'treasury-bot', runtime: 'claude-code' });
  });

  it('allows spending exactly up to the period cap', () => {
    const r = evaluate(baseInput({ payload: { ...baseInput().payload, amount: 50_000 }, periodSpentMinor: 200_000 }));
    expect(r.decision).toBe('allow');
    expect(r.remainingThisPeriod).toBe(0);
  });
});

describe('evaluate — caps', () => {
  it('denies per_tx_cap when a single tx exceeds max_amount_per_tx', () => {
    const inp = baseInput();
    inp.payload.amount = 200_000; // $2,000 > $1,000
    inp.context.amount = 200_000;
    const r = evaluate(inp);
    expect(r.decision).toBe('deny');
    expect(r.reason).toBe('per_tx_cap');
  });

  it('denies period_cap when cumulative would exceed max_amount_per_period', () => {
    const r = evaluate(baseInput({ periodSpentMinor: 250_000 })); // already at cap
    expect(r.decision).toBe('deny');
    expect(r.reason).toBe('period_cap');
    expect(r.remainingThisPeriod).toBe(0);
  });

  it('period_cap boundary: 2000 spent + 500 = 2500 allowed, +600 denied', () => {
    const ok = evaluate(baseInput({ periodSpentMinor: 200_000 }));
    expect(ok.decision).toBe('allow');
    const inp = baseInput({ periodSpentMinor: 200_000 });
    inp.payload.amount = 60_000;
    inp.context.amount = 60_000;
    const bad = evaluate(inp);
    expect(bad.reason).toBe('period_cap');
  });
});

describe('evaluate — mandate validity', () => {
  it('denies mandate_revoked (live check)', () => {
    const inp = baseInput();
    inp.mandate!.status = 'revoked';
    const r = evaluate(inp);
    expect(r.reason).toBe('mandate_revoked');
    expect(r.chain).not.toBeNull(); // chain still disclosed for the audit log
  });

  it('denies mandate_expired', () => {
    const inp = baseInput();
    inp.mandate!.expires_at = new Date(NOW - 1).toISOString();
    expect(evaluate(inp).reason).toBe('mandate_expired');
  });

  it('denies mandate_not_yet_valid', () => {
    const inp = baseInput();
    inp.mandate!.not_before = new Date(NOW + 10_000).toISOString();
    expect(evaluate(inp).reason).toBe('mandate_not_yet_valid');
  });

  it('denies mandate_not_found', () => {
    expect(evaluate(baseInput({ mandate: null })).reason).toBe('mandate_not_found');
  });
});

describe('evaluate — identity & scope', () => {
  it('denies unknown_agent when agent record is missing', () => {
    expect(evaluate(baseInput({ agent: null })).reason).toBe('unknown_agent');
  });

  it('denies unknown_agent when agent is revoked', () => {
    const inp = baseInput();
    inp.agent!.status = 'revoked';
    expect(evaluate(inp).reason).toBe('unknown_agent');
  });

  it('denies bad_signature when sigValid is false', () => {
    expect(evaluate(baseInput({ sigValid: false })).reason).toBe('bad_signature');
  });

  it('denies wrong_platform when scope does not list the calling platform', () => {
    const inp = baseInput();
    inp.mandate!.scopes = [defaultScope({ platforms: ['plt_other'] })];
    expect(evaluate(inp).reason).toBe('wrong_platform');
  });

  it('denies scope_not_found for an uncovered action', () => {
    const inp = baseInput();
    inp.payload.action = 'account.withdraw';
    inp.context.action = 'account.withdraw';
    expect(evaluate(inp).reason).toBe('scope_not_found');
  });

  it('denies context_mismatch when platform executes a different amount than signed', () => {
    const inp = baseInput();
    inp.context.amount = 60_000; // signed 50_000
    expect(evaluate(inp).reason).toBe('context_mismatch');
  });

  it('denies context_mismatch when the assertion targets a different platform', () => {
    const inp = baseInput();
    inp.payload.platform = 'plt_other';
    expect(evaluate(inp).reason).toBe('context_mismatch');
  });
});

describe('evaluate — principal standing', () => {
  it('denies kyc_lapsed when principal is not verified', () => {
    const inp = baseInput();
    inp.principal!.kyc = 'lapsed';
    expect(evaluate(inp).reason).toBe('kyc_lapsed');
  });

  it('denies sanctions_hit when the screen is not clear', () => {
    expect(evaluate(baseInput({ sanctionsClear: false })).reason).toBe('sanctions_hit');
  });

  it('denies principal_mismatch when the mandate principal is unknown', () => {
    expect(evaluate(baseInput({ principal: null })).reason).toBe('principal_mismatch');
  });
});

describe('evaluate — replay window', () => {
  it('denies replay when nonce was already used', () => {
    expect(evaluate(baseInput({ nonceUsed: true })).reason).toBe('replay');
  });

  it('denies stale when the timestamp is outside ±120s', () => {
    const inp = baseInput();
    inp.payload.iat = Math.floor(NOW / 1000) - 121;
    expect(evaluate(inp).reason).toBe('stale');
  });

  it('allows a timestamp at the +120s boundary', () => {
    const inp = baseInput();
    inp.payload.iat = Math.floor(NOW / 1000) + 120;
    expect(evaluate(inp).decision).toBe('allow');
  });
});
