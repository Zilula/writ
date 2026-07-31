import { signCompact, verifyCompact, type JWK } from './crypto.js';
import { newId } from './ids.js';
import { mandate as mandateSchema, issueMandateInput, type Mandate, type IssueMandateInput } from './schema.js';

/**
 * Issue and sign a mandate with the passport issuance key (the CA model,
 * SPEC §2). Returns the fully-formed, signed mandate document. The
 * `issuer_sig` is a compact JWS over the mandate's semantic fields so any
 * holder of the issuance public key can verify authenticity offline.
 */
export async function issueMandate(input: IssueMandateInput, issuanceKey: JWK, now = new Date()): Promise<Mandate> {
  const parsed = issueMandateInput.parse(input);
  const id = newId('mnd');
  const issued_at = now.toISOString();
  const not_before = parsed.not_before ?? issued_at;

  const unsigned = {
    id,
    principal: parsed.principal,
    agent: parsed.agent,
    scopes: parsed.scopes,
    not_before,
    expires_at: parsed.expires_at,
    status: 'active' as const,
    issued_at,
  };

  const issuer_sig = await signCompact({ mandate: unsigned }, issuanceKey);
  const doc: Mandate = { ...unsigned, issuer_sig };
  return mandateSchema.parse(doc);
}

/** Verify a mandate's issuer signature against the issuance public key. */
export async function verifyMandateSignature(m: Mandate, issuancePublicKey: JWK): Promise<boolean> {
  try {
    const payload = await verifyCompact<{ mandate: Record<string, unknown> }>(m.issuer_sig, issuancePublicKey);
    const signed = payload.mandate;
    // The signed body must match the mandate's current semantic fields
    // (status is mutable — revocation is a live check, not re-signed).
    return (
      signed.id === m.id &&
      signed.principal === m.principal &&
      signed.agent === m.agent &&
      signed.expires_at === m.expires_at &&
      JSON.stringify(signed.scopes) === JSON.stringify(m.scopes)
    );
  } catch {
    return false;
  }
}
