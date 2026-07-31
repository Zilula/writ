/**
 * Integration tests for the ship-hardening pass, exercised against a REAL
 * better-sqlite3 database (not the in-memory ports): the boot-time secret
 * migration (plaintext → scrypt + lookup index), the auth resolution path, and
 * the expired-nonce sweeper. Uses only the app's public functions.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';

// Point the DB at a throwaway file BEFORE the db module is ever initialized.
const DB_FILE = join(mkdtempSync(join(tmpdir(), 'passport-hardening-')), 'passport.db');
process.env.PASSPORT_DB = DB_FILE;

/** Seed a legacy (pre-hashing) DB: old-shape tables + plaintext secrets. */
function seedLegacyDb(): void {
  const raw = new Database(DB_FILE);
  raw.pragma('journal_mode = WAL');
  // Old schema — deliberately WITHOUT the *_lookup columns, to exercise the ALTER path.
  raw.exec(`
    CREATE TABLE principals (
      id TEXT PRIMARY KEY, type TEXT NOT NULL DEFAULT 'individual', country TEXT NOT NULL DEFAULT 'US',
      kyc TEXT NOT NULL DEFAULT 'unverified', accredited INTEGER NOT NULL DEFAULT 0,
      name TEXT NOT NULL DEFAULT '', secret TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE platforms (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, api_key TEXT NOT NULL, public_jwk TEXT, created_at TEXT NOT NULL
    );
  `);
  raw.prepare('INSERT INTO principals (id, secret, created_at) VALUES (?, ?, ?)').run('prn_legacy', 'prn_sk_legacyplain', new Date().toISOString());
  raw.prepare('INSERT INTO platforms (id, name, api_key, created_at) VALUES (?, ?, ?, ?)').run('plt_legacy', 'Legacy', 'plt_sk_legacyplain', new Date().toISOString());
  raw.close();
}

function bearerReq(token: string): Request {
  return new Request('http://passport.test/x', { headers: { authorization: `Bearer ${token}` } });
}

let db: ReturnType<typeof import('../src/db/index.js')['getDb']>;
let auth: typeof import('../src/lib/auth.js');
let sweeper: typeof import('../src/lib/sweeper.js');
let schema: typeof import('../src/db/schema.js');

beforeAll(async () => {
  seedLegacyDb();
  const dbMod = await import('../src/db/index.js');
  auth = await import('../src/lib/auth.js');
  sweeper = await import('../src/lib/sweeper.js');
  schema = await import('../src/db/schema.js');
  db = dbMod.getDb(); // triggers ensureColumn + migratePlaintextSecrets on first call
});

describe('boot-time secret migration', () => {
  it('re-hashes legacy plaintext principal secrets and backfills the lookup index', () => {
    const p = db.select().from(schema.principals).all().find((r) => r.id === 'prn_legacy')!;
    expect(p.secret.startsWith('scrypt$')).toBe(true);
    expect(p.secretLookup).toBeTruthy();
  });

  it('re-hashes legacy plaintext platform api keys', () => {
    const pl = db.select().from(schema.platforms).all().find((r) => r.id === 'plt_legacy')!;
    expect(pl.apiKey.startsWith('scrypt$')).toBe(true);
    expect(pl.apiKeyLookup).toBeTruthy();
  });
});

describe('auth resolves against hashed secrets', () => {
  it('authPrincipal accepts the original plaintext secret and rejects a wrong one', () => {
    expect(auth.authPrincipal(bearerReq('prn_sk_legacyplain'))?.id).toBe('prn_legacy');
    expect(auth.authPrincipal(bearerReq('prn_sk_wrong'))).toBeNull();
    expect(auth.authPrincipal(bearerReq(''))).toBeNull();
  });

  it('authPlatform accepts the original plaintext api key and rejects a wrong one', () => {
    expect(auth.authPlatform(bearerReq('plt_sk_legacyplain'))?.id).toBe('plt_legacy');
    expect(auth.authPlatform(bearerReq('plt_sk_wrong'))).toBeNull();
  });
});

describe('expired-nonce sweeper', () => {
  it('deletes only nonces whose replay window has closed', () => {
    const now = Date.now();
    db.insert(schema.nonces).values({ nonce: 'expired-1', notAfter: now - 1000 }).run();
    db.insert(schema.nonces).values({ nonce: 'expired-2', notAfter: now - 5 }).run();
    db.insert(schema.nonces).values({ nonce: 'fresh-1', notAfter: now + 60_000 }).run();

    const removed = sweeper.sweepExpiredNonces(db, now);
    expect(removed).toBe(2);

    const remaining = db.select().from(schema.nonces).all().map((r) => r.nonce);
    expect(remaining).toContain('fresh-1');
    expect(remaining).not.toContain('expired-1');
  });

  it('startNonceSweeper runs the sweep and reports the count (pure scheduler)', () => {
    let swept = 0;
    let reported = -1;
    const handle = sweeper.startNonceSweeper(() => (swept += 3), { intervalMs: 60_000, onSweep: (n) => (reported = n) });
    const removed = handle.runOnce();
    handle.stop();
    expect(removed).toBe(3);
    expect(reported).toBe(3);
    expect(swept).toBe(3);
  });
});
