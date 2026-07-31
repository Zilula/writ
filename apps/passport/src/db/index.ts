import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { isAbsolute, resolve } from 'node:path';
import { hashSecret, isHashedSecret, secretLookup } from '@passport/core';
import * as schema from './schema.js';
import { startNonceSweeper, sweepExpiredNonces } from '../lib/sweeper.js';

let _db: ReturnType<typeof drizzle<typeof schema>> | null = null;

/** DDL run on first boot — idempotent, avoids a separate migration step for the MVP. */
const DDL = `
CREATE TABLE IF NOT EXISTS principals (
  id TEXT PRIMARY KEY, type TEXT NOT NULL DEFAULT 'individual', country TEXT NOT NULL DEFAULT 'US',
  kyc TEXT NOT NULL DEFAULT 'unverified', accredited INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '', secret TEXT NOT NULL, secret_lookup TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, principal TEXT NOT NULL, name TEXT NOT NULL, runtime TEXT NOT NULL,
  public_jwk TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mandates (
  id TEXT PRIMARY KEY, principal TEXT NOT NULL, agent TEXT NOT NULL, doc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', not_before TEXT NOT NULL, expires_at TEXT NOT NULL,
  issued_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS platforms (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, api_key TEXT NOT NULL, api_key_lookup TEXT,
  public_jwk TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL, platform TEXT NOT NULL, agent TEXT, mandate TEXT,
  principal TEXT, action TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
  decision TEXT NOT NULL, reason TEXT NOT NULL, chain TEXT, receipt TEXT NOT NULL,
  countersig TEXT, countersigned_at TEXT
);
CREATE TABLE IF NOT EXISTS nonces ( nonce TEXT PRIMARY KEY, not_after INTEGER NOT NULL );
CREATE TABLE IF NOT EXISTS spend (
  id INTEGER PRIMARY KEY AUTOINCREMENT, mandate TEXT NOT NULL, action TEXT NOT NULL,
  amount INTEGER NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spend_mandate ON spend (mandate, action, at);
CREATE INDEX IF NOT EXISTS idx_verif_platform ON verifications (platform, created_at);
CREATE INDEX IF NOT EXISTS idx_agents_principal ON agents (principal);
CREATE INDEX IF NOT EXISTS idx_mandates_principal ON mandates (principal);
CREATE INDEX IF NOT EXISTS idx_nonces_not_after ON nonces (not_after);
`;

function dbPath(): string {
  const p = process.env.PASSPORT_DB ?? 'passport.db';
  return isAbsolute(p) ? p : resolve(process.cwd(), p);
}

type RawDb = Database.Database;

/** Add a column to an existing table if it is missing (SQLite has no idempotent ADD COLUMN). */
function ensureColumn(sqlite: RawDb, table: string, column: string, decl: string): void {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
  }
}

/**
 * Migrate any plaintext principal secrets / platform api keys to scrypt hashes,
 * populating the deterministic lookup index at the same time. Idempotent: rows
 * already in `scrypt$…` form are skipped, so it is safe to run on every boot —
 * including against a persistent production volume that still holds legacy rows.
 */
function migratePlaintextSecrets(sqlite: RawDb): void {
  const tx = sqlite.transaction(() => {
    const principals = sqlite.prepare('SELECT id, secret FROM principals').all() as Array<{ id: string; secret: string }>;
    const setPrincipal = sqlite.prepare('UPDATE principals SET secret = ?, secret_lookup = ? WHERE id = ?');
    for (const row of principals) {
      if (isHashedSecret(row.secret)) continue;
      setPrincipal.run(hashSecret(row.secret), secretLookup(row.secret), row.id);
    }

    const platforms = sqlite.prepare('SELECT id, api_key FROM platforms').all() as Array<{ id: string; api_key: string }>;
    const setPlatform = sqlite.prepare('UPDATE platforms SET api_key = ?, api_key_lookup = ? WHERE id = ?');
    for (const row of platforms) {
      if (isHashedSecret(row.api_key)) continue;
      setPlatform.run(hashSecret(row.api_key), secretLookup(row.api_key), row.id);
    }
  });
  tx();
}

export function getDb() {
  if (_db) return _db;
  const sqlite = new Database(dbPath());
  sqlite.pragma('journal_mode = WAL');
  sqlite.exec(DDL);
  // Bring an existing (pre-hashing) volume up to schema, then re-hash legacy secrets.
  ensureColumn(sqlite, 'principals', 'secret_lookup', 'TEXT');
  ensureColumn(sqlite, 'platforms', 'api_key_lookup', 'TEXT');
  // Indexes on the lookup columns must come after the columns are guaranteed to exist.
  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS idx_principals_secret_lookup ON principals (secret_lookup);
    CREATE INDEX IF NOT EXISTS idx_platforms_api_key_lookup ON platforms (api_key_lookup);
  `);
  migratePlaintextSecrets(sqlite);
  _db = drizzle(sqlite, { schema });
  // Boring periodic cleanup of expired nonce rows.
  startNonceSweeper(() => sweepExpiredNonces(_db!, Date.now()));
  return _db;
}

export { schema };
