import { z } from 'zod';
import { newId } from '@passport/core';
import { getDb, schema } from '@/db/index';
import { error, json, parseBody } from '@/lib/http';
import { authPrincipal } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const jwk = z.object({ kty: z.string(), crv: z.string(), x: z.string() }).passthrough();

const body = z.object({
  name: z.string().min(1),
  runtime: z.string().min(1).default('unknown'),
  public_jwk: jwk,
});

/** Register an agent's public key under the authenticated principal (SPEC §4). */
export async function POST(req: Request) {
  const auth = authPrincipal(req);
  if (!auth) return error('unauthorized — principal Bearer secret required', 401);

  const parsed = await parseBody(req, body);
  if (!parsed.ok) return parsed.res;

  const id = newId('agt');
  getDb()
    .insert(schema.agents)
    .values({
      id,
      principal: auth.id,
      name: parsed.data.name,
      runtime: parsed.data.runtime,
      publicJwk: JSON.stringify(parsed.data.public_jwk),
      status: 'active',
      createdAt: new Date().toISOString(),
    })
    .run();

  return json({ id, principal: auth.id, name: parsed.data.name, runtime: parsed.data.runtime }, 201);
}
