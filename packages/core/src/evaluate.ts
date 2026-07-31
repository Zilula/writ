import type { AgentRecord, MandateRecord, PrincipalRecord } from './records.js';
import type { AssertionPayload, Chain, MandateScope, Reason, VerifyContext } from './schema.js';
import { withinReplayWindow } from './time.js';

export interface EvaluateInput {
  /** The claims from the (already signature-verified) assertion. */
  payload: AssertionPayload;
  /** What the platform is about to execute. Must match the signed assertion. */
  context: VerifyContext;
  /** The platform resolved from the API key. Authoritative — not client-supplied. */
  platformId: string;
  /** Current time, ms epoch. Injected for determinism. */
  now: number;
  /** null => unknown agent. */
  agent: AgentRecord | null;
  /** null => mandate not found. */
  mandate: MandateRecord | null;
  /** null => principal not found. */
  principal: PrincipalRecord | null;
  /** Result of verifying the agent signature over the assertion. */
  sigValid: boolean;
  /** Whether this nonce has already been consumed by a prior ALLOW. */
  nonceUsed: boolean;
  /** Cumulative minor units already spent this period for this mandate+action. */
  periodSpentMinor: number;
  /** Sanctions screen result (stub in MVP). true = clear. */
  sanctionsClear: boolean;
}

export interface EvaluateResult {
  decision: 'allow' | 'deny';
  reason: Reason;
  chain: Chain | null;
  /** The scope that matched (present once scope resolution succeeds). */
  scope: MandateScope | null;
  /** Minor units left in the period after this tx if allowed; else current remaining. */
  remainingThisPeriod: number;
}

function deny(reason: Reason, chain: Chain | null = null, remaining = 0): EvaluateResult {
  return { decision: 'deny', reason, chain, scope: null, remainingThisPeriod: remaining };
}

/**
 * The pure verification decision (SPEC §3.3). No I/O, no clock, no crypto —
 * every stateful input is passed in, so this is 100% unit-testable and the
 * single source of truth for allow/deny. Fails closed: any missing precondition
 * denies.
 *
 * Check order matters: identity → replay → mandate validity → scope/platform →
 * caps → principal standing. Earlier, cheaper, more fundamental checks first.
 */
export function evaluate(input: EvaluateInput): EvaluateResult {
  const { payload, context, platformId, now, agent, mandate, principal } = input;

  // 1. Agent identity + signature.
  if (!agent || agent.status !== 'active') return deny('unknown_agent');
  if (!input.sigValid) return deny('bad_signature');

  // 2. Replay protection: single-use nonce + ±120s window.
  if (input.nonceUsed) return deny('replay');
  if (!withinReplayWindow(payload.iat, now)) return deny('stale');

  // 3. The signed assertion must match what the platform is executing, and the
  //    agent must be who signed. Prevents a $500 signature executing a $2000 action.
  if (payload.agent !== agent.id) return deny('agent_mismatch');
  if (
    payload.action !== context.action ||
    payload.amount !== context.amount ||
    payload.currency !== context.currency.toUpperCase() ||
    payload.platform !== platformId
  ) {
    return deny('context_mismatch');
  }

  // 4. Mandate existence + binding.
  if (!mandate) return deny('mandate_not_found');
  if (mandate.agent !== agent.id) return deny('agent_mismatch');
  if (!principal || mandate.principal !== principal.id) return deny('principal_mismatch');

  // Build the disclosed chain now that identity is resolved (used for allow and deny logs).
  const baseChain: Chain = {
    principal: { type: principal.type, country: principal.country, kyc: principal.kyc, accredited: principal.accredited },
    agent: { id: agent.id, name: agent.name, runtime: agent.runtime },
    mandate: { id: mandate.id, remaining_this_period: 0 },
  };

  // 5. Mandate validity window + revocation (live check — revocation is instant).
  if (mandate.status === 'revoked') return deny('mandate_revoked', baseChain);
  const notBefore = Date.parse(mandate.not_before);
  const expiresAt = Date.parse(mandate.expires_at);
  if (now < notBefore) return deny('mandate_not_yet_valid', baseChain);
  if (now >= expiresAt) return deny('mandate_expired', baseChain);

  // 6. Scope resolution: action must be covered, at this platform, in this currency.
  const scope = mandate.scopes.find((s) => s.action === payload.action);
  if (!scope) return deny('scope_not_found', baseChain);
  if (!scope.platforms.includes(platformId)) return deny('wrong_platform', baseChain);
  if (scope.currency.toUpperCase() !== payload.currency) return deny('currency_mismatch', baseChain);

  // 7. Caps. Per-transaction first, then cumulative period counter.
  if (payload.amount > scope.max_amount_per_tx) {
    const remaining = Math.max(0, scope.max_amount_per_period - input.periodSpentMinor);
    return { decision: 'deny', reason: 'per_tx_cap', chain: { ...baseChain, mandate: { ...baseChain.mandate, remaining_this_period: remaining } }, scope, remainingThisPeriod: remaining };
  }
  const wouldSpend = input.periodSpentMinor + payload.amount;
  if (wouldSpend > scope.max_amount_per_period) {
    const remaining = Math.max(0, scope.max_amount_per_period - input.periodSpentMinor);
    return { decision: 'deny', reason: 'period_cap', chain: { ...baseChain, mandate: { ...baseChain.mandate, remaining_this_period: remaining } }, scope, remainingThisPeriod: remaining };
  }

  // 8. Principal standing: KYC + sanctions.
  if (principal.kyc !== 'verified') return deny('kyc_lapsed', baseChain);
  if (!input.sanctionsClear) return deny('sanctions_hit', baseChain);

  // Allow.
  const remainingAfter = scope.max_amount_per_period - wouldSpend;
  return {
    decision: 'allow',
    reason: 'ok',
    chain: { ...baseChain, mandate: { ...baseChain.mandate, remaining_this_period: remainingAfter } },
    scope,
    remainingThisPeriod: remainingAfter,
  };
}
