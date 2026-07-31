import { signCompact, tryVerifyCompact, unsafeDecode, type JWK } from './crypto.js';
import { newNonce } from './ids.js';
import { assertionPayload, type AssertionPayload } from './schema.js';

export interface BuildAssertionInput {
  agent: string;
  mandate: string;
  action: string;
  amount: number;
  currency: string;
  platform: string;
  /** unix seconds; defaults to now. */
  iat?: number;
  /** override nonce (tests); defaults to a fresh uuid. */
  nonce?: string;
}

/**
 * Build and sign an agent assertion (SPEC §3.1). The agent signs
 * `{agent, mandate, action, amount, currency, platform, nonce, iat}` with its
 * private key; the compact JWS is presented as the `X-Passport` header.
 */
export async function buildAssertion(input: BuildAssertionInput, agentPrivateKey: JWK): Promise<string> {
  const payload: AssertionPayload = assertionPayload.parse({
    agent: input.agent,
    mandate: input.mandate,
    action: input.action,
    amount: input.amount,
    currency: input.currency.toUpperCase(),
    platform: input.platform,
    nonce: input.nonce ?? newNonce(),
    iat: input.iat ?? Math.floor(Date.now() / 1000),
  });
  return signCompact(payload, agentPrivateKey);
}

/** Read the agent id from an assertion WITHOUT verifying — used to look up the key. */
export function peekAgentId(jws: string): string | null {
  try {
    const claims = unsafeDecode<{ agent?: unknown }>(jws);
    return typeof claims.agent === 'string' ? claims.agent : null;
  } catch {
    return null;
  }
}

export interface AssertionCheck {
  valid: boolean;
  payload: AssertionPayload | null;
  error?: string;
}

/** Verify an assertion's signature against the agent public key and validate its shape. */
export async function verifyAssertion(jws: string, agentPublicKey: JWK): Promise<AssertionCheck> {
  const res = await tryVerifyCompact(jws, agentPublicKey);
  if (!res.ok) return { valid: false, payload: null, error: res.error };
  const parsed = assertionPayload.safeParse(res.payload);
  if (!parsed.success) return { valid: false, payload: null, error: parsed.error.message };
  return { valid: true, payload: parsed.data };
}
