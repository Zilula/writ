import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { generateKeypair, publicFromPrivate, type JWK } from '@passport/core';

/** Persisted agent identity: keypair + registration + demo context. */
export interface AgentIdentity {
  agentId: string | null;
  name: string;
  runtime: string;
  privateJwk: JWK;
  publicJwk: JWK;
  /** Convenience context for the demo: which mandate/platform to present against. */
  mandate: string | null;
  platform: string | null;
}

function homeDir(): string {
  const h = process.env.PASSPORT_AGENT_HOME ?? '.passport-agent';
  return isAbsolute(h) ? h : resolve(process.cwd(), h);
}

function keyPath(): string {
  return join(homeDir(), 'agent.json');
}

/** Load the local identity, creating a fresh keypair on first use. */
export async function loadOrCreateIdentity(opts: { name?: string; runtime?: string } = {}): Promise<AgentIdentity> {
  const path = keyPath();
  if (existsSync(path)) {
    return JSON.parse(readFileSync(path, 'utf8')) as AgentIdentity;
  }
  const { privateJwk, publicJwk } = await generateKeypair();
  const identity: AgentIdentity = {
    agentId: null,
    name: opts.name ?? 'treasury-bot',
    runtime: opts.runtime ?? 'claude-code',
    privateJwk,
    publicJwk,
    mandate: null,
    platform: null,
  };
  saveIdentity(identity);
  return identity;
}

export function saveIdentity(identity: AgentIdentity): void {
  const path = keyPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(identity, null, 2));
}

export function loadIdentity(): AgentIdentity | null {
  const path = keyPath();
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as AgentIdentity;
}

/** Public JWK to share with the principal for registration. */
export function publicKeyOf(identity: AgentIdentity): JWK {
  return publicFromPrivate(identity.privateJwk);
}

export { homeDir };
