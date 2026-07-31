import { z } from 'zod';

// --- Primitives -----------------------------------------------------------

export const minorUnits = z
  .number()
  .int('amounts must be integer minor units')
  .nonnegative('amounts must be >= 0');

export const currency = z.string().length(3).toUpperCase();

export const period = z.enum(['day', 'week', 'month']);

export const kycStatus = z.enum(['unverified', 'pending', 'verified', 'lapsed']);

export const principalType = z.enum(['individual', 'entity']);

export const decision = z.enum(['allow', 'deny']);

/**
 * Every reason a decision can carry. `ok` is the only allow reason.
 * Spec §3.4 lists a representative subset; this is the complete closed set.
 */
export const denyReason = z.enum([
  'ok',
  'unknown_agent',
  'bad_signature',
  'replay',
  'stale',
  'mandate_not_found',
  'mandate_revoked',
  'mandate_expired',
  'mandate_not_yet_valid',
  'agent_mismatch',
  'principal_mismatch',
  'context_mismatch',
  'scope_not_found',
  'wrong_platform',
  'currency_mismatch',
  'per_tx_cap',
  'period_cap',
  'kyc_lapsed',
  'sanctions_hit',
]);
export type Reason = z.infer<typeof denyReason>;

// --- Mandate --------------------------------------------------------------

export const mandateScope = z.object({
  action: z.string().min(1),
  max_amount_per_tx: minorUnits,
  max_amount_per_period: minorUnits,
  period,
  currency,
  platforms: z.array(z.string().min(1)).min(1),
  purpose: z.string().optional(),
});
export type MandateScope = z.infer<typeof mandateScope>;

export const mandateStatus = z.enum(['active', 'revoked']);

/** The canonical mandate document (SPEC §2). Amounts in minor units. */
export const mandate = z.object({
  id: z.string().startsWith('mnd_'),
  principal: z.string().startsWith('prn_'),
  agent: z.string().startsWith('agt_'),
  scopes: z.array(mandateScope).min(1),
  not_before: z.string().datetime(),
  expires_at: z.string().datetime(),
  status: mandateStatus,
  issued_at: z.string().datetime(),
  issuer_sig: z.string().min(1),
});
export type Mandate = z.infer<typeof mandate>;

/** Input to issue a mandate (before we sign / assign an id). */
export const issueMandateInput = z.object({
  principal: z.string().startsWith('prn_'),
  agent: z.string().startsWith('agt_'),
  scopes: z.array(mandateScope).min(1),
  not_before: z.string().datetime().optional(),
  expires_at: z.string().datetime(),
});
export type IssueMandateInput = z.infer<typeof issueMandateInput>;

// --- Assertion (agent-signed presentation, SPEC §3.1) --------------------

/**
 * The claims an agent signs (compact JWS, EdDSA) and presents as
 * `X-Passport`. `iat` is unix seconds and doubles as the replay timestamp.
 */
export const assertionPayload = z.object({
  agent: z.string().startsWith('agt_'),
  mandate: z.string().startsWith('mnd_'),
  action: z.string().min(1),
  amount: minorUnits,
  currency,
  platform: z.string().startsWith('plt_'),
  nonce: z.string().min(8),
  iat: z.number().int().positive(),
});
export type AssertionPayload = z.infer<typeof assertionPayload>;

/** What the platform is actually about to execute; must match the signed assertion. */
export const verifyContext = z.object({
  action: z.string().min(1),
  amount: minorUnits,
  currency,
});
export type VerifyContext = z.infer<typeof verifyContext>;

// --- Verify API response (SPEC §3.4) -------------------------------------

/** Selective disclosure: platforms see attributes, never PII. */
export const disclosedPrincipal = z.object({
  type: principalType,
  country: z.string().length(2),
  kyc: kycStatus,
  accredited: z.boolean(),
});

export const disclosedAgent = z.object({
  id: z.string().startsWith('agt_'),
  name: z.string(),
  runtime: z.string(),
});

export const disclosedMandate = z.object({
  id: z.string().startsWith('mnd_'),
  remaining_this_period: minorUnits,
});

export const chain = z.object({
  principal: disclosedPrincipal,
  agent: disclosedAgent,
  mandate: disclosedMandate,
});
export type Chain = z.infer<typeof chain>;

export const verifyResponse = z.object({
  decision,
  reason: denyReason,
  chain: chain.nullable(),
  verification_id: z.string().startsWith('vrf_'),
  receipt: z.string(),
});
export type VerifyResponse = z.infer<typeof verifyResponse>;
