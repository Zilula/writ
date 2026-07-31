import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db/index';
import { error, json } from '@/lib/http';
import { authPrincipal } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Revoke a mandate. Live — the next verify denies immediately (SPEC §3, §6 step 4). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = authPrincipal(req);
  if (!auth) return error('unauthorized', 401);
  const { id } = await ctx.params;

  const db = getDb();
  const mandate = db.select().from(schema.mandates).where(eq(schema.mandates.id, id)).get();
  if (!mandate || mandate.principal !== auth.id) return error('mandate not found', 404);

  db.update(schema.mandates).set({ status: 'revoked' }).where(eq(schema.mandates.id, id)).run();

  // Keep the stored document's status in sync so exports reflect revocation.
  try {
    const doc = JSON.parse(mandate.doc) as { status: string };
    doc.status = 'revoked';
    db.update(schema.mandates).set({ doc: JSON.stringify(doc) }).where(eq(schema.mandates.id, id)).run();
  } catch {
    /* doc parse best-effort */
  }

  return json({ id, status: 'revoked' });
}
