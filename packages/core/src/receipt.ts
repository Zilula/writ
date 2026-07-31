import { signCompact, tryVerifyCompact, type JWK } from './crypto.js';
import type { Chain, Reason } from './schema.js';

/** Claims embedded in a passport-signed receipt (SPEC §3.4). */
export interface ReceiptClaims {
  verification_id: string;
  decision: 'allow' | 'deny';
  reason: Reason;
  platform: string;
  agent: string | null;
  mandate: string | null;
  action: string;
  amount: number;
  currency: string;
  chain: Chain | null;
  ts: string;
}

/** Sign a receipt with the passport issuance key. */
export async function signReceipt(claims: ReceiptClaims, issuanceKey: JWK): Promise<string> {
  return signCompact({ ...claims } as unknown as Record<string, unknown>, issuanceKey);
}

/** Verify a receipt against the passport issuance public key. */
export async function verifyReceipt(jws: string, issuancePublicKey: JWK): Promise<ReceiptClaims | null> {
  const res = await tryVerifyCompact<ReceiptClaims>(jws, issuancePublicKey);
  return res.ok ? res.payload : null;
}

/** Claims a platform signs when co-signing a verification (SPEC §5). */
export interface CountersignClaims {
  verification_id: string;
  decision: 'allow' | 'deny';
  platform: string;
  /** Platform's own reference for the executed action (e.g. its ledger tx id). */
  platform_ref?: string;
  ts: string;
}

/** A platform co-signs a verification with its own key. */
export async function countersign(claims: CountersignClaims, platformKey: JWK): Promise<string> {
  return signCompact({ ...claims } as unknown as Record<string, unknown>, platformKey);
}

/** Verify a platform countersignature against the platform's registered public key. */
export async function verifyCountersign(
  jws: string,
  platformPublicKey: JWK,
): Promise<CountersignClaims | null> {
  const res = await tryVerifyCompact<CountersignClaims>(jws, platformPublicKey);
  return res.ok ? res.payload : null;
}
