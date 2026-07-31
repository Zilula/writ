import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db/index';
import { error, json } from '@/lib/http';
import { authPrincipal } from '@/lib/auth';
import { listAgents, listMandates, listVerificationsForPrincipal } from '@/lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Aggregated read model for the principal dashboard. Principal-authed. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = authPrincipal(req);
  const { id } = await ctx.params;
  if (!auth || auth.id !== id) return error('unauthorized', 401);

  const p = getDb().select().from(schema.principals).where(eq(schema.principals.id, id)).get();
  if (!p) return error('principal not found', 404);

  const agents = listAgents(id).map((a) => ({ id: a.id, name: a.name, runtime: a.runtime, status: a.status, createdAt: a.createdAt }));
  const mandates = listMandates(id).map((m) => ({
    id: m.id,
    agent: m.agent,
    status: m.status,
    notBefore: m.notBefore,
    expiresAt: m.expiresAt,
    scopes: (JSON.parse(m.doc) as { scopes: unknown }).scopes,
  }));
  const activity = listVerificationsForPrincipal(id, 100).map((v) => ({
    id: v.id,
    createdAt: v.createdAt,
    platform: v.platform,
    agent: v.agent,
    action: v.action,
    amount: v.amount,
    currency: v.currency,
    decision: v.decision,
    reason: v.reason,
    countersigned: Boolean(v.countersig),
  }));

  return json({
    principal: { id: p.id, name: p.name, type: p.type, country: p.country, kyc: p.kyc, accredited: p.accredited },
    agents,
    mandates,
    activity,
  });
}
