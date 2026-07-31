import type { Config } from 'drizzle-kit';

/**
 * Drizzle Kit config. The MVP bootstraps tables via idempotent DDL on boot
 * (src/db/index.ts), so migrations are optional — but this lets you run
 * `drizzle-kit generate` / `studio` against the same schema when you want them.
 */
export default {
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: { url: process.env.PASSPORT_DB ?? 'passport.db' },
} satisfies Config;
