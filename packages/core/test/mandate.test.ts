import { describe, expect, it } from 'vitest';
import { generateKeypair, publicFromPrivate } from '../src/crypto.js';
import { issueMandate, verifyMandateSignature } from '../src/mandate.js';
import { defaultScope } from './helpers.js';

const issueInput = {
  principal: 'prn_alice',
  agent: 'agt_treasury',
  scopes: [defaultScope()],
  expires_at: new Date(Date.now() + 1_000_000_000).toISOString(),
};

describe('mandate issuance', () => {
  it('issues a signed, well-formed mandate', async () => {
    const { privateJwk } = await generateKeypair();
    const m = await issueMandate(issueInput, privateJwk);
    expect(m.id).toMatch(/^mnd_/);
    expect(m.status).toBe('active');
    expect(m.issuer_sig).toBeTruthy();
    expect(m.scopes[0]!.max_amount_per_tx).toBe(100_000);
  });

  it('verifies the issuer signature against the issuance public key', async () => {
    const { privateJwk } = await generateKeypair();
    const m = await issueMandate(issueInput, privateJwk);
    const pub = publicFromPrivate(privateJwk);
    expect(await verifyMandateSignature(m, pub)).toBe(true);
  });

  it('fails verification against a different key', async () => {
    const a = await generateKeypair();
    const b = await generateKeypair();
    const m = await issueMandate(issueInput, a.privateJwk);
    expect(await verifyMandateSignature(m, b.publicJwk)).toBe(false);
  });

  it('detects tampering with the scope after issuance', async () => {
    const { privateJwk } = await generateKeypair();
    const pub = publicFromPrivate(privateJwk);
    const m = await issueMandate(issueInput, privateJwk);
    m.scopes[0]!.max_amount_per_tx = 999_999_999; // tamper
    expect(await verifyMandateSignature(m, pub)).toBe(false);
  });
});
