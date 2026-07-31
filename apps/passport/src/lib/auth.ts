import { eq } from 'drizzle-orm';
import { secretLookup, verifySecret } from '@passport/core';
import { getDb, schema } from '../db/index.js';

/** Extract a Bearer token from an Authorization header. */
export function bearer(req: Request): string | null {
  const h = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1]!.trim() : null;
}

export interface PlatformAuth {
  id: string;
  name: string;
  publicJwk: string | null;
}

/**
 * Resolve a platform from its API key. O(1) indexed lookup by the deterministic
 * SHA-256 index, then a constant-time scrypt verify against the hash-at-rest.
 * Returns null if the key is unknown or does not verify.
 */
export function authPlatform(req: Request): PlatformAuth | null {
  const key = bearer(req);
  if (!key) return null;
  const db = getDb();
  const row = db.select().from(schema.platforms).where(eq(schema.platforms.apiKeyLookup, secretLookup(key))).get();
  if (!row || !verifySecret(key, row.apiKey)) return null;
  return { id: row.id, name: row.name, publicJwk: row.publicJwk };
}

/** Resolve a principal from its API secret. Indexed lookup + constant-time verify. */
export function authPrincipal(req: Request): { id: string } | null {
  const secret = bearer(req);
  if (!secret) return null;
  const db = getDb();
  const row = db.select().from(schema.principals).where(eq(schema.principals.secretLookup, secretLookup(secret))).get();
  if (!row || !verifySecret(secret, row.secret)) return null;
  return { id: row.id };
}

/** Admin/bootstrap token (platform self-registration). */
export function isAdmin(req: Request): boolean {
  const token = bearer(req);
  return Boolean(token) && token === (process.env.PASSPORT_ADMIN_TOKEN ?? 'dev_admin_token');
}
