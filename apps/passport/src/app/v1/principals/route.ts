import { z } from 'zod';
import { hashSecret, newId, secretLookup } from '@passport/core';
import { randomUUID } from 'node:crypto';
import { getDb, schema } from '@/db/index';
import { error, json, parseBody } from '@/lib/http';
import { sandboxKyc } from '@/lib/kyc';
import { ONBOARD_RULE, clientIp, rateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  name: z.string().min(1),
  country: z.string().length(2).default('US'),
  type: z.enum(['individual', 'entity']).default('individual'),
  accredited: z.boolean().default(false),
  /** If present, run sandbox KYC immediately. */
  kyc: z
    .object({ sandboxOutcome: z.enum(['verified', 'pending', 'declined']).optional() })
    .optional(),
});

/** Create a principal. Returns the principal id + a one-time API secret (Bearer for principal-scoped ops). */
export async function POST(req: Request) {
  // Public onboarding endpoint — rate-limit per source IP.
  const rl = rateLimit(`onboard:${clientIp(req)}`, ONBOARD_RULE);
  if (!rl.allowed) {
    return error('rate limit exceeded', 429, { retry_after: rl.retryAfterSec });
  }

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;
  const { name, country, type, accredited, kyc } = parsed.data;

  const id = newId('prn');
  const secret = `prn_sk_${randomUUID().replace(/-/g, '')}`;
  let kycStatus: 'unverified' | 'pending' | 'verified' = 'unverified';
  let accreditedFinal = accredited;

  if (kyc) {
    const result = await sandboxKyc.submit({ name, country, type, accredited, sandboxOutcome: kyc.sandboxOutcome });
    kycStatus = result.status === 'declined' ? 'unverified' : result.status;
    accreditedFinal = result.accredited;
  }

  getDb()
    .insert(schema.principals)
    .values({
      id,
      type,
      country: country.toUpperCase(),
      kyc: kycStatus,
      accredited: accreditedFinal,
      name,
      // Stored scrypt-hashed; the plaintext is returned once, below, and never persisted.
      secret: hashSecret(secret),
      secretLookup: secretLookup(secret),
      createdAt: new Date().toISOString(),
    })
    .run();

  return json({ id, secret, kyc: kycStatus, accredited: accreditedFinal }, 201);
}
