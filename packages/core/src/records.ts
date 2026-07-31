import type { JWK } from './crypto.js';
import type { Chain, MandateScope, Reason } from './schema.js';

/** Denormalized records the verifier reads. Storage-agnostic (the app maps rows → these). */

export interface AgentRecord {
  id: string;
  principal: string;
  name: string;
  runtime: string;
  publicJwk: JWK;
  status: 'active' | 'revoked';
}

export interface PrincipalRecord {
  id: string;
  type: 'individual' | 'entity';
  country: string; // ISO-3166 alpha-2
  kyc: 'unverified' | 'pending' | 'verified' | 'lapsed';
  accredited: boolean;
}

export interface MandateRecord {
  id: string;
  principal: string;
  agent: string;
  scopes: MandateScope[];
  not_before: string;
  expires_at: string;
  status: 'active' | 'revoked';
  issued_at: string;
}

/** Immutable audit record of one decision (SPEC §1, §5). */
export interface VerificationRecord {
  id: string;
  created_at: string;
  platform: string;
  agent: string | null;
  mandate: string | null;
  principal: string | null;
  action: string;
  amount: number;
  currency: string;
  decision: 'allow' | 'deny';
  reason: Reason;
  chain: Chain | null;
  receipt: string; // JWS by passport issuance key
  countersig: string | null; // JWS by platform key (co-signing, SPEC §5)
  countersigned_at: string | null;
}
