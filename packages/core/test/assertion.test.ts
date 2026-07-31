import { describe, expect, it } from 'vitest';
import { buildAssertion, peekAgentId, verifyAssertion } from '../src/assertion.js';
import { generateKeypair } from '../src/crypto.js';

const input = {
  agent: 'agt_treasury',
  mandate: 'mnd_1',
  action: 'account.refill',
  amount: 50_000,
  currency: 'USD',
  platform: 'plt_northbank',
};

describe('assertion signing & verification', () => {
  it('round-trips: sign with private key, verify with public key', async () => {
    const { privateJwk, publicJwk } = await generateKeypair();
    const jws = await buildAssertion(input, privateJwk);
    const res = await verifyAssertion(jws, publicJwk);
    expect(res.valid).toBe(true);
    expect(res.payload?.action).toBe('account.refill');
    expect(res.payload?.amount).toBe(50_000);
    expect(res.payload?.nonce).toBeTruthy();
  });

  it('peekAgentId reads the agent id without verifying', async () => {
    const { privateJwk } = await generateKeypair();
    const jws = await buildAssertion(input, privateJwk);
    expect(peekAgentId(jws)).toBe('agt_treasury');
  });

  it('rejects a signature from the wrong key', async () => {
    const a = await generateKeypair();
    const b = await generateKeypair();
    const jws = await buildAssertion(input, a.privateJwk);
    const res = await verifyAssertion(jws, b.publicJwk); // verify with a DIFFERENT key
    expect(res.valid).toBe(false);
  });

  it('rejects a tampered payload', async () => {
    const { privateJwk, publicJwk } = await generateKeypair();
    const jws = await buildAssertion(input, privateJwk);
    const [h, , s] = jws.split('.');
    // Swap the payload segment for a forged one (amount 999999) — signature no longer matches.
    const forged = Buffer.from(
      JSON.stringify({ ...input, amount: 999_999, nonce: 'x', iat: Math.floor(Date.now() / 1000) }),
    ).toString('base64url');
    const tampered = `${h}.${forged}.${s}`;
    const res = await verifyAssertion(tampered, publicJwk);
    expect(res.valid).toBe(false);
  });

  it('peekAgentId returns null on garbage', () => {
    expect(peekAgentId('not-a-jws')).toBeNull();
  });
});
