import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db/index';
import { error, json, parseBody } from '@/lib/http';
import { authPrincipal } from '@/lib/auth';
import { sandboxKyc } from '@/lib/kyc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  sandboxOutcome: z.enum(['verified', 'pending', 'declined']).optional(),
  accredited: z.boolean().optional(),
});

/** Run (sandbox) KYC for a principal. Principal-authed. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = authPrincipal(req);
  const { id } = await ctx.params;
  if (!auth || auth.id !== id) return error('unauthorized', 401);

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;

  const db = getDb();
  const p = db.select().from(schema.principals).where(eq(schema.principals.id, id)).get();
  if (!p) return error('principal not found', 404);

  const result = await sandboxKyc.submit({
    name: p.name,
    country: p.country,
    type: p.type as 'individual' | 'entity',
    accredited: parsed.data.accredited ?? p.accredited,
    sandboxOutcome: parsed.data.sandboxOutcome,
  });
  const kyc = result.status === 'declined' ? 'unverified' : result.status;

  db.update(schema.principals)
    .set({ kyc, accredited: result.accredited })
    .where(eq(schema.principals.id, id))
    .run();

  return json({ id, kyc, accredited: result.accredited, vendor: result.vendor, inquiryId: result.inquiryId });
}
