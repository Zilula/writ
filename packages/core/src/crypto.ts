import {
  generateKeyPair,
  exportJWK,
  importJWK,
  SignJWT,
  jwtVerify,
  decodeJwt,
  type JWK,
} from 'jose';

/** jose accepts CryptoKey | KeyObject | Uint8Array as a signing/verifying key. */
type KeyMaterial = Awaited<ReturnType<typeof importJWK>>;

export const ALG = 'EdDSA';

export interface KeyPairJWK {
  /** Private key JWK (contains `d`). Keep secret. */
  privateJwk: JWK;
  /** Public key JWK (safe to share / register). */
  publicJwk: JWK;
}

/** Generate a fresh Ed25519 keypair as JWKs. */
export async function generateKeypair(): Promise<KeyPairJWK> {
  const { publicKey, privateKey } = await generateKeyPair(ALG, {
    crv: 'Ed25519',
    extractable: true,
  });
  const privateJwk = await exportJWK(privateKey);
  const publicJwk = await exportJWK(publicKey);
  return { privateJwk, publicJwk };
}

/** Derive the public JWK from a private JWK (strip the `d` component). */
export function publicFromPrivate(privateJwk: JWK): JWK {
  const { d: _d, ...pub } = privateJwk;
  return pub;
}

async function importPrivate(jwk: JWK): Promise<KeyMaterial> {
  return importJWK(jwk, ALG);
}

async function importPublic(jwk: JWK): Promise<KeyMaterial> {
  return importJWK(jwk, ALG);
}

/**
 * Sign an arbitrary claims object as a compact JWS (EdDSA). Used for agent
 * assertions, mandate issuer signatures, receipts, and countersignatures.
 */
export async function signCompact(
  claims: Record<string, unknown>,
  privateJwk: JWK,
): Promise<string> {
  const key = await importPrivate(privateJwk);
  return new SignJWT(claims).setProtectedHeader({ alg: ALG, typ: 'JWT' }).sign(key);
}

/** Verify a compact JWS against a public JWK. Throws on any failure. */
export async function verifyCompact<T = Record<string, unknown>>(
  jws: string,
  publicJwk: JWK,
): Promise<T> {
  const key = await importPublic(publicJwk);
  const { payload } = await jwtVerify(jws, key, { algorithms: [ALG] });
  return payload as T;
}

/** Verify a compact JWS, returning a boolean instead of throwing. */
export async function tryVerifyCompact<T = Record<string, unknown>>(
  jws: string,
  publicJwk: JWK,
): Promise<{ ok: true; payload: T } | { ok: false; error: string }> {
  try {
    const payload = await verifyCompact<T>(jws, publicJwk);
    return { ok: true, payload };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Decode a compact JWS WITHOUT verifying — used only to read the agent id so we can fetch its key. */
export function unsafeDecode<T = Record<string, unknown>>(jws: string): T {
  return decodeJwt(jws) as T;
}

export type { JWK };
