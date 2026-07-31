import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

/** KYC'd principal. `name` is PII and is NEVER disclosed to platforms (selective disclosure, SPEC §3). */
export const principals = sqliteTable('principals', {
  id: text('id').primaryKey(),
  type: text('type').notNull().default('individual'),
  country: text('country').notNull().default('US'),
  kyc: text('kyc').notNull().default('unverified'),
  accredited: integer('accredited', { mode: 'boolean' }).notNull().default(false),
  name: text('name').notNull().default(''),
  secret: text('secret').notNull(), // principal API secret (Bearer), scrypt-hashed at rest
  secretLookup: text('secret_lookup'), // SHA-256 index of the secret for O(1) auth lookup
  createdAt: text('created_at').notNull(),
});

export const agents = sqliteTable('agents', {
  id: text('id').primaryKey(),
  principal: text('principal').notNull(),
  name: text('name').notNull(),
  runtime: text('runtime').notNull(),
  publicJwk: text('public_jwk').notNull(), // JSON
  status: text('status').notNull().default('active'),
  createdAt: text('created_at').notNull(),
});

export const mandates = sqliteTable('mandates', {
  id: text('id').primaryKey(),
  principal: text('principal').notNull(),
  agent: text('agent').notNull(),
  doc: text('doc').notNull(), // full signed mandate document (JSON)
  status: text('status').notNull().default('active'),
  notBefore: text('not_before').notNull(),
  expiresAt: text('expires_at').notNull(),
  issuedAt: text('issued_at').notNull(),
  createdAt: text('created_at').notNull(),
});

export const platforms = sqliteTable('platforms', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  apiKey: text('api_key').notNull(), // platform API key (Bearer), scrypt-hashed at rest
  apiKeyLookup: text('api_key_lookup'), // SHA-256 index of the api key for O(1) verify-path lookup
  publicJwk: text('public_jwk'), // JSON, for countersign verification
  createdAt: text('created_at').notNull(),
});

export const verifications = sqliteTable('verifications', {
  id: text('id').primaryKey(),
  createdAt: text('created_at').notNull(),
  platform: text('platform').notNull(),
  agent: text('agent'),
  mandate: text('mandate'),
  principal: text('principal'),
  action: text('action').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').notNull(),
  decision: text('decision').notNull(),
  reason: text('reason').notNull(),
  chain: text('chain'), // JSON
  receipt: text('receipt').notNull(),
  countersig: text('countersig'),
  countersignedAt: text('countersigned_at'),
});

export const nonces = sqliteTable('nonces', {
  nonce: text('nonce').primaryKey(),
  notAfter: integer('not_after').notNull(),
});

export const spend = sqliteTable('spend', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mandate: text('mandate').notNull(),
  action: text('action').notNull(),
  amount: integer('amount').notNull(),
  at: integer('at').notNull(), // ms epoch
});
