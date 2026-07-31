import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { verifyCountersign, type JWK } from '@passport/core';
import { getDb, schema } from '@/db/index';
import { error, json, parseBody } from '@/lib/http';
import { authPlatform } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  /** Compact JWS signed by the platform key over {verification_id, decision, platform, ...}. */
  countersig: z.string().min(1),
});

/**
 * Co-signing (SPEC §5). After a platform executes an allowed action it signs
 * the verification with its own key; a record signed by BOTH the passport and
 * the counterparty is the Evidence-Layer L2 law, from day zero.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const platform = authPlatform(req);
  if (!platform) return error('unauthorized — platform API key required', 401);
  const { id } = await ctx.params;

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;

  const db = getDb();
  const v = db.select().from(schema.verifications).where(eq(schema.verifications.id, id)).get();
  if (!v) return error('verification not found', 404);
  if (v.platform !== platform.id) return error('verification belongs to another platform', 403);
  if (!platform.publicJwk) return error('platform has no registered public key to verify a countersignature', 400);

  const claims = await verifyCountersign(parsed.data.countersig, JSON.parse(platform.publicJwk) as JWK);
  if (!claims) return error('invalid countersignature (does not verify against platform key)', 422);
  if (claims.verification_id !== id || claims.platform !== platform.id) {
    return error('countersignature claims do not match this verification', 422);
  }

  const countersignedAt = new Date().toISOString();
  db.update(schema.verifications)
    .set({ countersig: parsed.data.countersig, countersignedAt })
    .where(eq(schema.verifications.id, id))
    .run();

  return json({ id, countersigned: true, countersigned_at: countersignedAt, both_signed: true });
}
