import { randomBytes, randomUUID } from 'node:crypto';

/** ID prefixes per SPEC §1. */
export type IdPrefix = 'prn' | 'agt' | 'mnd' | 'plt' | 'vrf' | 'non';

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** URL-safe, lowercase base36-ish random suffix. */
function suffix(len = 24): string {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += ALPHABET[bytes[i]! % ALPHABET.length];
  }
  return out;
}

/** Generate a prefixed identifier, e.g. `mnd_9f3k...`. */
export function newId(prefix: IdPrefix): string {
  return `${prefix}_${suffix()}`;
}

/** A random nonce for replay protection. */
export function newNonce(): string {
  return randomUUID();
}
