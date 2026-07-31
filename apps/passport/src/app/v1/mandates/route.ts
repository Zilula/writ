import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { issueMandate, mandateScope } from '@passport/core';
import { getDb, schema } from '@/db/index';
import { error, json, parseBody } from '@/lib/http';
import { authPrincipal } from '@/lib/auth';
import { getIssuanceKey } from '@/lib/issuance';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const body = z.object({
  agent: z.string().startsWith('agt_'),
  scopes: z.array(mandateScope).min(1),
  not_before: z.string().datetime().optional(),
  expires_at: z.string().datetime().optional(),
});

/** Issue a signed mandate from the authenticated principal to one of its agents (SPEC §2, §4). */
export async function POST(req: Request) {
  const auth = authPrincipal(req);
  if (!auth) return error('unauthorized — principal Bearer secret required', 401);

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;

  const db = getDb();
  const agent = db.select().from(schema.agents).where(eq(schema.agents.id, parsed.data.agent)).get();
  if (!agent || agent.principal !== auth.id) return error('agent not found for this principal', 404);

  const expires_at = parsed.data.expires_at ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
  const { privateJwk } = await getIssuanceKey();

  const mandate = await issueMandate(
    {
      principal: auth.id,
      agent: parsed.data.agent,
      scopes: parsed.data.scopes,
      not_before: parsed.data.not_before,
      expires_at,
    },
    privateJwk,
  );

  db.insert(schema.mandates)
    .values({
      id: mandate.id,
      principal: mandate.principal,
      agent: mandate.agent,
      doc: JSON.stringify(mandate),
      status: mandate.status,
      notBefore: mandate.not_before,
      expiresAt: mandate.expires_at,
      issuedAt: mandate.issued_at,
      createdAt: new Date().toISOString(),
    })
    .run();

  return json(mandate, 201);
}
