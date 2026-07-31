import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { generateKeypair, publicFromPrivate, type JWK } from '@passport/core';

/**
 * The passport issuance key (CA key, SPEC §2) used to sign mandates and
 * receipts. Sourced from PASSPORT_ISSUANCE_KEY (JWK JSON). If unset, a dev key
 * is generated once and persisted to .passport/issuance.jwk so it survives
 * restarts — production should always set the env var explicitly.
 */
let _cache: Promise<{ privateJwk: JWK; publicJwk: JWK }> | null = null;

function keyFile(): string {
  const p = process.env.PASSPORT_ISSUANCE_KEY_FILE ?? '.passport/issuance.jwk';
  return isAbsolute(p) ? p : resolve(process.cwd(), p);
}

async function resolveKey(): Promise<{ privateJwk: JWK; publicJwk: JWK }> {
  const env = process.env.PASSPORT_ISSUANCE_KEY;
  if (env) {
    const privateJwk = JSON.parse(env) as JWK;
    return { privateJwk, publicJwk: publicFromPrivate(privateJwk) };
  }
  const file = keyFile();
  if (existsSync(file)) {
    const privateJwk = JSON.parse(readFileSync(file, 'utf8')) as JWK;
    return { privateJwk, publicJwk: publicFromPrivate(privateJwk) };
  }
  const { privateJwk, publicJwk } = await generateKeypair();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(privateJwk));
  // eslint-disable-next-line no-console
  console.warn(`[passport] PASSPORT_ISSUANCE_KEY not set — generated a dev key at ${file}`);
  return { privateJwk, publicJwk };
}

export function getIssuanceKey(): Promise<{ privateJwk: JWK; publicJwk: JWK }> {
  if (!_cache) _cache = resolveKey();
  return _cache;
}
