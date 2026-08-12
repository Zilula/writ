/**
 * @writhq/sdk — the agent-side SDK for Writ (KYA — Know Your Agent).
 *
 * Give your agents authority they can prove. This package holds an agent's
 * Ed25519 keypair, signs mandate-scoped assertions, and attaches them as the
 * `X-Passport` header so a platform can verify the full chain of agency:
 *
 *   action  ← agent      (this keypair)
 *           ← mandate    (scope, caps, expiry, revocable)
 *           ← principal  (KYC'd human or entity)
 *           ← liability
 *
 * The wire protocol keeps the historical `X-Passport` header and JWS assertion
 * format; this SDK is the ergonomic wrapper around it.
 */

// Agent runtime: PassportAgent (holds the key, signs + presents assertions),
// local keystore helpers, and identity types.
export * from '@passport/agent';

// Core primitives an agent commonly needs directly.
export {
  generateKeypair,
  publicFromPrivate,
  buildAssertion,
  verifyAssertion,
  peekAgentId,
  signCompact,
  verifyCompact,
  tryVerifyCompact,
  unsafeDecode,
  toMinor,
  formatMinor,
  isValidMinor,
  ALG,
} from '@passport/core';

export type {
  JWK,
  KeyPairJWK,
  BuildAssertionInput,
  AssertionCheck,
  AssertionPayload,
  VerifyResponse,
} from '@passport/core';
