import { buildAssertion, type JWK } from '@passport/core';
import {
  loadIdentity,
  loadOrCreateIdentity,
  publicKeyOf,
  saveIdentity,
  type AgentIdentity,
} from './keystore.js';

export * from './keystore.js';

export interface PassportAgentConfig {
  passportUrl?: string;
  name?: string;
  runtime?: string;
}

export interface PresentArgs {
  action: string;
  amount: number;
  currency?: string;
  platform?: string;
  mandate?: string;
}

/**
 * Agent SDK. Holds the keypair, signs assertions, attaches the `X-Passport`
 * header. Registration is principal-authorized — the SDK exposes the public key
 * for the principal to register, then records the returned agent id.
 */
export class PassportAgent {
  identity: AgentIdentity;
  readonly passportUrl: string;

  private constructor(identity: AgentIdentity, passportUrl: string) {
    this.identity = identity;
    this.passportUrl = passportUrl.replace(/\/$/, '');
  }

  static async load(config: PassportAgentConfig = {}): Promise<PassportAgent> {
    const identity = await loadOrCreateIdentity({ name: config.name, runtime: config.runtime });
    return new PassportAgent(identity, config.passportUrl ?? process.env.PASSPORT_URL ?? 'http://localhost:3000');
  }

  get publicJwk(): JWK {
    return publicKeyOf(this.identity);
  }

  get agentId(): string | null {
    return this.identity.agentId;
  }

  /** Record the agent id returned by the passport after the principal registers this key. */
  setAgentId(id: string): void {
    this.identity.agentId = id;
    saveIdentity(this.identity);
  }

  /** Persist the demo context (mandate + platform) so present() can default them. */
  setContext(ctx: { mandate?: string; platform?: string }): void {
    if (ctx.mandate !== undefined) this.identity.mandate = ctx.mandate;
    if (ctx.platform !== undefined) this.identity.platform = ctx.platform;
    saveIdentity(this.identity);
  }

  /** Build a signed assertion (compact JWS) for the given action/amount. */
  async sign(args: PresentArgs): Promise<string> {
    if (!this.identity.agentId) throw new Error('agent not registered yet — register the public key with a principal first');
    const mandate = args.mandate ?? this.identity.mandate;
    const platform = args.platform ?? this.identity.platform;
    if (!mandate) throw new Error('no mandate configured — pass { mandate } or call setContext()');
    if (!platform) throw new Error('no platform configured — pass { platform } or call setContext()');
    return buildAssertion(
      {
        agent: this.identity.agentId,
        mandate,
        action: args.action,
        amount: args.amount,
        currency: args.currency ?? 'USD',
        platform,
      },
      this.identity.privateJwk,
    );
  }

  /**
   * Present an assertion to a platform endpoint (attaches X-Passport). Returns
   * the platform's HTTP response. The demo brokerage endpoint is a POST that
   * takes `{ amount_minor }` and echoes a receipt + balance.
   */
  async present(url: string, args: PresentArgs & { body?: Record<string, unknown>; method?: string }): Promise<{ status: number; body: unknown }> {
    const assertion = await this.sign(args);
    const res = await fetch(url, {
      method: args.method ?? 'POST',
      headers: { 'content-type': 'application/json', 'x-passport': assertion },
      body: JSON.stringify({ amount_minor: args.amount, ...(args.body ?? {}) }),
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }
}

export function currentIdentity(): AgentIdentity | null {
  return loadIdentity();
}
