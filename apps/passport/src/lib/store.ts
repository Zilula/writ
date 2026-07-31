import { and, desc, eq, gte, sql } from 'drizzle-orm';
import {
  type AgentRecord,
  type JWK,
  type MandateRecord,
  type PrincipalRecord,
  type VerificationRecord,
  type VerifyPorts,
} from '@passport/core';
import { getDb, schema } from '../db/index.js';
import { screenSanctions } from './sanctions.js';

/**
 * Maps SQLite rows onto the storage-agnostic records that `@passport/core`
 * consumes, and implements the VerifyPorts the verify pipeline needs.
 */

export function loadAgentRecord(id: string): AgentRecord | null {
  const row = getDb().select().from(schema.agents).where(eq(schema.agents.id, id)).get();
  if (!row) return null;
  return {
    id: row.id,
    principal: row.principal,
    name: row.name,
    runtime: row.runtime,
    publicJwk: JSON.parse(row.publicJwk) as JWK,
    status: row.status as 'active' | 'revoked',
  };
}

export function loadMandateRecord(id: string): MandateRecord | null {
  const row = getDb().select().from(schema.mandates).where(eq(schema.mandates.id, id)).get();
  if (!row) return null;
  const doc = JSON.parse(row.doc) as { scopes: MandateRecord['scopes'] };
  return {
    id: row.id,
    principal: row.principal,
    agent: row.agent,
    scopes: doc.scopes,
    not_before: row.notBefore,
    expires_at: row.expiresAt,
    status: row.status as 'active' | 'revoked',
    issued_at: row.issuedAt,
  };
}

export function loadPrincipalRecord(id: string): PrincipalRecord | null {
  const row = getDb().select().from(schema.principals).where(eq(schema.principals.id, id)).get();
  if (!row) return null;
  return {
    id: row.id,
    type: row.type as 'individual' | 'entity',
    country: row.country,
    kyc: row.kyc as PrincipalRecord['kyc'],
    accredited: row.accredited,
  };
}

/** The VerifyPorts implementation backed by SQLite. `issuanceKey` is pre-resolved. */
export function makePorts(issuanceKey: JWK): VerifyPorts {
  const db = getDb();
  return {
    now: () => Date.now(),
    async loadAgent(id) {
      return loadAgentRecord(id);
    },
    async loadMandate(id) {
      return loadMandateRecord(id);
    },
    async loadPrincipal(id) {
      return loadPrincipalRecord(id);
    },
    async isNonceUsed(nonce) {
      const row = db.select().from(schema.nonces).where(eq(schema.nonces.nonce, nonce)).get();
      return Boolean(row);
    },
    async consumeNonce(nonce, notAfterMs) {
      db.insert(schema.nonces).values({ nonce, notAfter: notAfterMs }).onConflictDoNothing().run();
    },
    async periodSpentMinor(mandate, action, sinceMs) {
      const row = db
        .select({ total: sql<number>`coalesce(sum(${schema.spend.amount}), 0)` })
        .from(schema.spend)
        .where(and(eq(schema.spend.mandate, mandate), eq(schema.spend.action, action), gte(schema.spend.at, sinceMs)))
        .get();
      return row?.total ?? 0;
    },
    async recordSpend(mandate, action, amount, at) {
      db.insert(schema.spend).values({ mandate, action, amount, at }).run();
    },
    async screenSanctions(principal) {
      return screenSanctions(principal);
    },
    async persistVerification(record: VerificationRecord) {
      db.insert(schema.verifications)
        .values({
          id: record.id,
          createdAt: record.created_at,
          platform: record.platform,
          agent: record.agent,
          mandate: record.mandate,
          principal: record.principal,
          action: record.action,
          amount: record.amount,
          currency: record.currency,
          decision: record.decision,
          reason: record.reason,
          chain: record.chain ? JSON.stringify(record.chain) : null,
          receipt: record.receipt,
          countersig: record.countersig,
          countersignedAt: record.countersigned_at,
        })
        .run();
    },
    issuanceKey: () => issuanceKey,
  };
}

// --- Read helpers for dashboards / audit export --------------------------

export function listAgents(principal: string) {
  return getDb().select().from(schema.agents).where(eq(schema.agents.principal, principal)).all();
}

export function listMandates(principal: string) {
  return getDb().select().from(schema.mandates).where(eq(schema.mandates.principal, principal)).orderBy(desc(schema.mandates.createdAt)).all();
}

export function listVerificationsForPrincipal(principal: string, limit = 100) {
  return getDb().select().from(schema.verifications).where(eq(schema.verifications.principal, principal)).orderBy(desc(schema.verifications.createdAt)).limit(limit).all();
}

export function listVerificationsForPlatform(platform: string, limit = 200) {
  return getDb().select().from(schema.verifications).where(eq(schema.verifications.platform, platform)).orderBy(desc(schema.verifications.createdAt)).limit(limit).all();
}

export function getVerification(id: string) {
  return getDb().select().from(schema.verifications).where(eq(schema.verifications.id, id)).get();
}
