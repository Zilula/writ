import { peekAgentId, verifyAssertion } from './assertion.js';
import { evaluate } from './evaluate.js';
import { newId } from './ids.js';
import type { AgentRecord, MandateRecord, PrincipalRecord, VerificationRecord } from './records.js';
import { signReceipt, type ReceiptClaims } from './receipt.js';
import type { VerifyContext, VerifyResponse } from './schema.js';
import { periodWindowStart } from './time.js';
import type { JWK } from './crypto.js';

/**
 * Ports the orchestrator needs from the host app (SQLite in the MVP). Keeps
 * `@passport/core` free of any framework or DB dependency: the app implements
 * these against Drizzle, tests implement them in-memory.
 */
export interface VerifyPorts {
  now(): number;
  loadAgent(agentId: string): Promise<AgentRecord | null>;
  loadMandate(mandateId: string): Promise<MandateRecord | null>;
  loadPrincipal(principalId: string): Promise<PrincipalRecord | null>;
  /** True if this nonce was already consumed by a prior allow. */
  isNonceUsed(nonce: string): Promise<boolean>;
  /** Atomically consume a nonce (called only on allow). */
  consumeNonce(nonce: string, notAfterMs: number): Promise<void>;
  /** Cumulative allowed spend for mandate+action since `sinceMs`. */
  periodSpentMinor(mandateId: string, action: string, sinceMs: number): Promise<number>;
  /** Record an allowed spend against the counter. */
  recordSpend(mandateId: string, action: string, amountMinor: number, atMs: number): Promise<void>;
  /** Sanctions screen (stub in MVP). true = clear. */
  screenSanctions(principal: PrincipalRecord): Promise<boolean>;
  /** Persist the immutable verification record. */
  persistVerification(record: VerificationRecord): Promise<void>;
  /** The passport issuance private key (for signing receipts). */
  issuanceKey(): JWK;
}

export interface RunVerifyResult {
  response: VerifyResponse;
  record: VerificationRecord;
}

/**
 * The full verify pipeline (SPEC §3.2–3.4): decode → verify agent signature →
 * load chain → compute period spend → pure `evaluate` → persist an immutable,
 * receipt-signed record → on allow, consume nonce + increment counter.
 *
 * Fails closed at every step. Always produces a signed verification record —
 * a signed denial is itself evidence.
 */
export async function runVerify(
  rawAssertion: string,
  context: VerifyContext,
  platformId: string,
  ports: VerifyPorts,
): Promise<RunVerifyResult> {
  const now = ports.now();

  // Decode (unverified) just to find the agent, then verify the signature.
  const agentId = peekAgentId(rawAssertion);
  let agent: AgentRecord | null = null;
  let sigValid = false;
  let payload = null as Awaited<ReturnType<typeof verifyAssertion>>['payload'];

  if (agentId) {
    agent = await ports.loadAgent(agentId);
    if (agent) {
      const check = await verifyAssertion(rawAssertion, agent.publicJwk);
      sigValid = check.valid;
      payload = check.payload;
    }
  }

  // If we couldn't even parse a valid assertion, deny closed with a synthetic payload
  // reflecting the platform's declared context so the record is still meaningful.
  const effectivePayload =
    payload ??
    ({
      agent: agentId ?? 'agt_unknown',
      mandate: 'mnd_unknown',
      action: context.action,
      amount: context.amount,
      currency: context.currency.toUpperCase(),
      platform: platformId,
      nonce: 'none',
      iat: Math.floor(now / 1000),
    } as NonNullable<typeof payload>);

  let mandate: MandateRecord | null = null;
  let principal: PrincipalRecord | null = null;
  let periodSpent = 0;
  let nonceUsed = false;
  let sanctionsClear = true;

  if (payload) {
    mandate = await ports.loadMandate(payload.mandate);
    if (mandate) {
      principal = await ports.loadPrincipal(mandate.principal);
      const scope = mandate.scopes.find((s) => s.action === payload!.action);
      if (scope) {
        const windowStart = periodWindowStart(Date.parse(mandate.not_before), scope.period, now);
        periodSpent = await ports.periodSpentMinor(mandate.id, payload.action, windowStart);
      }
    }
    nonceUsed = await ports.isNonceUsed(payload.nonce);
    if (principal) sanctionsClear = await ports.screenSanctions(principal);
  }

  const result = evaluate({
    payload: effectivePayload,
    context,
    platformId,
    now,
    agent,
    mandate,
    principal,
    sigValid,
    nonceUsed,
    periodSpentMinor: periodSpent,
    sanctionsClear,
  });

  const verificationId = newId('vrf');
  const createdAt = new Date(now).toISOString();

  const receiptClaims: ReceiptClaims = {
    verification_id: verificationId,
    decision: result.decision,
    reason: result.reason,
    platform: platformId,
    agent: agent?.id ?? null,
    mandate: mandate?.id ?? null,
    action: effectivePayload.action,
    amount: effectivePayload.amount,
    currency: effectivePayload.currency,
    chain: result.chain,
    ts: createdAt,
  };
  const receipt = await signReceipt(receiptClaims, ports.issuanceKey());

  const record: VerificationRecord = {
    id: verificationId,
    created_at: createdAt,
    platform: platformId,
    agent: agent?.id ?? null,
    mandate: mandate?.id ?? null,
    principal: principal?.id ?? null,
    action: effectivePayload.action,
    amount: effectivePayload.amount,
    currency: effectivePayload.currency,
    decision: result.decision,
    reason: result.reason,
    chain: result.chain,
    receipt,
    countersig: null,
    countersigned_at: null,
  };

  await ports.persistVerification(record);

  // Side effects only on allow: consume the nonce and increment the period counter.
  if (result.decision === 'allow' && payload) {
    await ports.consumeNonce(payload.nonce, now + 1000 * 60 * 5);
    await ports.recordSpend(mandate!.id, payload.action, payload.amount, now);
  }

  const response: VerifyResponse = {
    decision: result.decision,
    reason: result.reason,
    chain: result.chain,
    verification_id: verificationId,
    receipt,
  };

  return { response, record };
}
