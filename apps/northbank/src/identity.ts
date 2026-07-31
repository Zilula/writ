import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { generateKeypair, publicFromPrivate, type JWK } from '@passport/core';

export interface PlatformIdentity {
  id: string;
  apiKey: string;
  privateJwk: JWK;
  publicJwk: JWK;
}

function home(): string {
  const h = process.env.NORTHBANK_KEY_HOME ?? '.northbank';
  return isAbsolute(h) ? h : resolve(process.cwd(), h);
}

/** Load or create Northbank's platform keypair (used to countersign verifications). */
export async function loadIdentity(): Promise<PlatformIdentity> {
  const id = process.env.NORTHBANK_PLATFORM_ID ?? 'plt_northbank';
  const apiKey = process.env.NORTHBANK_API_KEY ?? 'plt_sk_northbank_dev';
  const file = join(home(), 'platform.jwk');
  let privateJwk: JWK;
  if (existsSync(file)) {
    privateJwk = JSON.parse(readFileSync(file, 'utf8')) as JWK;
  } else {
    const kp = await generateKeypair();
    privateJwk = kp.privateJwk;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(privateJwk));
  }
  return { id, apiKey, privateJwk, publicJwk: publicFromPrivate(privateJwk) };
}

/** Register / upsert this platform with the passport (idempotent, retried). */
export async function selfRegister(identity: PlatformIdentity, passportUrl: string): Promise<boolean> {
  const admin = process.env.PASSPORT_ADMIN_TOKEN ?? 'dev_admin_token';
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const res = await fetch(`${passportUrl}/v1/platforms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
        body: JSON.stringify({ id: identity.id, name: 'Northbank Sandbox', api_key: identity.apiKey, public_jwk: identity.publicJwk }),
      });
      if (res.ok) return true;
    } catch {
      /* passport not up yet */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  return false;
}
