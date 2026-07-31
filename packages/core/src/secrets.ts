import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Hashing for presented secrets — principal API secrets (`prn_sk_…`) and
 * platform API keys (`plt_sk_…`). Pure, framework-free (node:crypto only) so it
 * lives in core and is unit-tested here.
 *
 * At rest a secret is stored as a scrypt KDF hash with a per-secret salt:
 *
 *   scrypt$<N>$<r>$<p>$<saltB64>$<hashB64>
 *
 * The `scrypt$` prefix makes hashed values self-describing and distinguishable
 * from any legacy plaintext row (which the boot-time migration re-hashes).
 *
 * Because these secrets are high-entropy random tokens (not human passwords),
 * we ALSO derive a deterministic `secretLookup()` index (SHA-256) that the app
 * stores in an indexed column. The verify path is then: O(1) indexed lookup by
 * `secretLookup` → one constant-time scrypt `verifySecret`. That keeps the hot
 * verify endpoint fast (no table scan, one KDF pass) while the at-rest hash
 * stays a proper salted KDF.
 */

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
  keylen: number;
}

/** Cost params: memory ≈ 128·N·r ≈ 16 MiB, ~a few ms per hash. Sane for the verify path. */
export const SCRYPT_DEFAULTS: ScryptParams = { N: 16384, r: 8, p: 1, keylen: 32 };

const PREFIX = 'scrypt';
// Give scrypt headroom above its default 32 MiB cap so N=16384,r=8 never throws.
const MAXMEM = 64 * 1024 * 1024;

/** True if `stored` is a scrypt KDF hash produced by {@link hashSecret}. */
export function isHashedSecret(stored: string): boolean {
  return typeof stored === 'string' && stored.startsWith(`${PREFIX}$`);
}

/** Hash a secret with scrypt and a fresh per-secret salt. Returns the encoded string. */
export function hashSecret(plain: string, params: ScryptParams = SCRYPT_DEFAULTS): string {
  const salt = randomBytes(16);
  const dk = scryptSync(plain, salt, params.keylen, { N: params.N, r: params.r, p: params.p, maxmem: MAXMEM });
  return [PREFIX, params.N, params.r, params.p, salt.toString('base64'), dk.toString('base64')].join('$');
}

/**
 * Constant-time verify of a presented secret against a stored value. Transparently
 * handles a legacy plaintext row (no `scrypt$` prefix) so auth keeps working in the
 * window before the boot migration re-hashes it.
 */
export function verifySecret(plain: string, stored: string): boolean {
  if (!isHashedSecret(stored)) return constantTimeStringEquals(plain, stored);
  const parts = stored.split('$');
  if (parts.length !== 6) return false;
  const [, nStr, rStr, pStr, saltB64, hashB64] = parts;
  const N = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  let expected: Buffer;
  let salt: Buffer;
  try {
    expected = Buffer.from(hashB64!, 'base64');
    salt = Buffer.from(saltB64!, 'base64');
  } catch {
    return false;
  }
  if (expected.length === 0) return false;
  const dk = scryptSync(plain, salt, expected.length, { N, r, p, maxmem: MAXMEM });
  return dk.length === expected.length && timingSafeEqual(dk, expected);
}

/**
 * Deterministic lookup index for a secret (SHA-256 hex). Safe to store in an
 * indexed column: the secrets are high-entropy random tokens, so the digest is
 * not brute-forceable and reveals nothing about the secret at rest.
 */
export function secretLookup(plain: string): string {
  return createHash('sha256').update(plain, 'utf8').digest('hex');
}

/** Length-safe constant-time string compare (used only for the transient legacy path). */
function constantTimeStringEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
