import { describe, expect, it } from 'vitest';
import { hashSecret, isHashedSecret, secretLookup, verifySecret } from '../src/secrets.js';

describe('secret hashing (scrypt KDF)', () => {
  it('produces a self-describing scrypt$ encoding', () => {
    const h = hashSecret('prn_sk_deadbeef');
    expect(isHashedSecret(h)).toBe(true);
    expect(h.split('$')).toHaveLength(6);
    expect(h.startsWith('scrypt$16384$8$1$')).toBe(true);
  });

  it('uses a fresh salt per call (same input → different hash)', () => {
    const a = hashSecret('same-secret');
    const b = hashSecret('same-secret');
    expect(a).not.toBe(b);
    // ...but both verify.
    expect(verifySecret('same-secret', a)).toBe(true);
    expect(verifySecret('same-secret', b)).toBe(true);
  });

  it('verifies the correct secret and rejects the wrong one', () => {
    const h = hashSecret('plt_sk_northbank_dev');
    expect(verifySecret('plt_sk_northbank_dev', h)).toBe(true);
    expect(verifySecret('plt_sk_wrong', h)).toBe(false);
    expect(verifySecret('', h)).toBe(false);
  });

  it('transparently handles a legacy plaintext value (pre-migration)', () => {
    const plaintext = 'plt_sk_legacy_plain';
    expect(isHashedSecret(plaintext)).toBe(false);
    expect(verifySecret('plt_sk_legacy_plain', plaintext)).toBe(true);
    expect(verifySecret('nope', plaintext)).toBe(false);
  });

  it('rejects a malformed stored hash rather than throwing', () => {
    expect(verifySecret('x', 'scrypt$16384$8$1$onlyfourparts')).toBe(false);
    expect(verifySecret('x', 'scrypt$notanumber$8$1$AAAA$BBBB')).toBe(false);
    expect(verifySecret('x', 'scrypt$16384$8$1$AAAA$')).toBe(false);
  });

  it('derives a stable, deterministic lookup index that differs per secret', () => {
    expect(secretLookup('token-a')).toBe(secretLookup('token-a'));
    expect(secretLookup('token-a')).not.toBe(secretLookup('token-b'));
    expect(secretLookup('token-a')).toMatch(/^[0-9a-f]{64}$/);
  });
});
