import { generateKeypair, type JWK } from '../src/crypto.js';
import { newId } from '../src/ids.js';
import type {
  AgentRecord,
  MandateRecord,
  PrincipalRecord,
  VerificationRecord,
} from '../src/records.js';
import type { MandateScope } from '../src/schema.js';
import type { VerifyPorts } from '../src/verify.js';

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export async function makeAgent(overrides: Partial<AgentRecord> = {}): Promise<{
  agent: AgentRecord;
  privateJwk: JWK;
}> {
  const { privateJwk, publicJwk } = await generateKeypair();
  const agent: AgentRecord = {
    id: overrides.id ?? newId('agt'),
    principal: overrides.principal ?? newId('prn'),
    name: overrides.name ?? 'treasury-bot',
    runtime: overrides.runtime ?? 'claude-code',
    publicJwk: overrides.publicJwk ?? publicJwk,
    status: overrides.status ?? 'active',
  };
  return { agent, privateJwk };
}

export function makePrincipal(overrides: Partial<PrincipalRecord> = {}): PrincipalRecord {
  return {
    id: overrides.id ?? newId('prn'),
    type: overrides.type ?? 'individual',
    country: overrides.country ?? 'US',
    kyc: overrides.kyc ?? 'verified',
    accredited: overrides.accredited ?? true,
  };
}

export function defaultScope(overrides: Partial<MandateScope> = {}): MandateScope {
  return {
    action: 'account.refill',
    max_amount_per_tx: 100_000, // $1,000
    max_amount_per_period: 250_000, // $2,500
    period: 'week',
    currency: 'USD',
    platforms: ['plt_northbank'],
    purpose: 'trading-capital',
    ...overrides,
  };
}

export function makeMandate(
  principal: string,
  agent: string,
  overrides: Partial<MandateRecord> = {},
): MandateRecord {
  const issued = overrides.issued_at ?? new Date(0).toISOString();
  return {
    id: overrides.id ?? newId('mnd'),
    principal,
    agent,
    scopes: overrides.scopes ?? [defaultScope()],
    not_before: overrides.not_before ?? issued,
    expires_at: overrides.expires_at ?? new Date(WEEK_MS * 52).toISOString(),
    status: overrides.status ?? 'active',
    issued_at: issued,
  };
}

/** In-memory implementation of VerifyPorts for integration-style tests. */
export class MemoryPorts implements VerifyPorts {
  clock: number;
  issuance: JWK;
  agents = new Map<string, AgentRecord>();
  mandates = new Map<string, MandateRecord>();
  principals = new Map<string, PrincipalRecord>();
  nonces = new Map<string, number>();
  spend: { mandate: string; action: string; amount: number; at: number }[] = [];
  verifications: VerificationRecord[] = [];
  sanctionsClear = true;

  constructor(issuance: JWK, clock = Date.now()) {
    this.issuance = issuance;
    this.clock = clock;
  }

  now(): number {
    return this.clock;
  }
  async loadAgent(id: string) {
    return this.agents.get(id) ?? null;
  }
  async loadMandate(id: string) {
    return this.mandates.get(id) ?? null;
  }
  async loadPrincipal(id: string) {
    return this.principals.get(id) ?? null;
  }
  async isNonceUsed(nonce: string) {
    return this.nonces.has(nonce);
  }
  async consumeNonce(nonce: string, notAfterMs: number) {
    this.nonces.set(nonce, notAfterMs);
  }
  async periodSpentMinor(mandate: string, action: string, sinceMs: number) {
    return this.spend
      .filter((s) => s.mandate === mandate && s.action === action && s.at >= sinceMs)
      .reduce((sum, s) => sum + s.amount, 0);
  }
  async recordSpend(mandate: string, action: string, amount: number, at: number) {
    this.spend.push({ mandate, action, amount, at });
  }
  async screenSanctions() {
    return this.sanctionsClear;
  }
  async persistVerification(record: VerificationRecord) {
    this.verifications.push(record);
  }
  issuanceKey() {
    return this.issuance;
  }
}
