import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db/index';
import { error, json, parseBody } from '@/lib/http';
import { authPrincipal } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const jwk = z.object({ kty: z.string(), crv: z.string(), x: z.string() }).passthrough();
const body = z.object({ public_jwk: jwk });

/** Rotate an agent's public key (SPEC §4). Principal-authed. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = authPrincipal(req);
  if (!auth) return error('unauthorized', 401);
  const { id } = await ctx.params;

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;

  const db = getDb();
  const agent = db.select().from(schema.agents).where(eq(schema.agents.id, id)).get();
  if (!agent || agent.principal !== auth.id) return error('agent not found', 404);

  db.update(schema.agents)
    .set({ publicJwk: JSON.stringify(parsed.data.public_jwk) })
    .where(eq(schema.agents.id, id))
    .run();

  return json({ id, rotated: true });
}
