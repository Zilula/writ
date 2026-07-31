import { z } from 'zod';
import { hashSecret, newId, secretLookup } from '@passport/core';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db/index';
import { error, json, parseBody } from '@/lib/http';
import { isAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const jwk = z.object({ kty: z.string(), crv: z.string(), x: z.string() }).passthrough();

const body = z.object({
  id: z.string().startsWith('plt_').optional(),
  name: z.string().min(1),
  api_key: z.string().min(8).optional(),
  public_jwk: jwk.optional(),
});

/**
 * Platform registration / upsert (SPEC §4). Admin/bootstrap-token gated. The
 * demo brokerage self-registers here on boot with its public key + API key.
 */
export async function POST(req: Request) {
  if (!isAdmin(req)) return error('unauthorized — admin token required', 401);

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;

  const db = getDb();
  const id = parsed.data.id ?? newId('plt');
  const apiKey = parsed.data.api_key ?? `plt_sk_${id}`;
  const publicJwk = parsed.data.public_jwk ? JSON.stringify(parsed.data.public_jwk) : null;
  // The api key is hashed at rest; the deterministic index makes verify-path lookup O(1).
  const apiKeyHash = hashSecret(apiKey);
  const apiKeyLookup = secretLookup(apiKey);

  const existing = db.select().from(schema.platforms).where(eq(schema.platforms.id, id)).get();
  if (existing) {
    db.update(schema.platforms)
      .set({ name: parsed.data.name, apiKey: apiKeyHash, apiKeyLookup, publicJwk: publicJwk ?? existing.publicJwk })
      .where(eq(schema.platforms.id, id))
      .run();
    return json({ id, name: parsed.data.name, api_key: apiKey, upserted: true });
  }

  db.insert(schema.platforms)
    .values({ id, name: parsed.data.name, apiKey: apiKeyHash, apiKeyLookup, publicJwk, createdAt: new Date().toISOString() })
    .run();

  return json({ id, name: parsed.data.name, api_key: apiKey, created: true }, 201);
}
