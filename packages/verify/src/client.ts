import type { VerifyResponse } from '@passport/core';

export interface KYAClientConfig {
  /** Base URL of the passport service. Default: env PASSPORT_URL or http://localhost:3000 */
  passportUrl?: string;
  /** Platform API key (Bearer). Default: env PLATFORM_API_KEY. */
  apiKey?: string;
}

export interface VerifyArgs {
  assertion: string;
  action: string;
  amount: number;
  currency?: string;
}

export type KYAOutcome =
  | { ok: true; response: VerifyResponse }
  | { ok: false; status: number; reason: string; message: string };

/**
 * Thin client for POST /v1/verify. Never throws — any transport or protocol
 * failure resolves to `{ ok: false }` so callers fail CLOSED.
 */
export class KYAClient {
  private readonly passportUrl: string;
  private readonly apiKey: string;

  constructor(config: KYAClientConfig = {}) {
    this.passportUrl = (config.passportUrl ?? process.env.PASSPORT_URL ?? 'http://localhost:3000').replace(/\/$/, '');
    this.apiKey = config.apiKey ?? process.env.PLATFORM_API_KEY ?? process.env.NORTHBANK_API_KEY ?? '';
  }

  async verify(args: VerifyArgs): Promise<KYAOutcome> {
    try {
      const res = await fetch(`${this.passportUrl}/v1/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          assertion: args.assertion,
          action: args.action,
          amount: args.amount,
          currency: args.currency ?? 'USD',
        }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          reason: String(body.reason ?? 'verify_error'),
          message: String(body.error ?? body.message ?? `passport returned ${res.status}`),
        };
      }
      const response = body as unknown as VerifyResponse;
      if (response.decision !== 'allow') {
        return { ok: false, status: 403, reason: response.reason, message: `denied: ${response.reason}` };
      }
      return { ok: true, response };
    } catch (err) {
      // Passport unreachable — fail closed.
      return { ok: false, status: 502, reason: 'passport_unreachable', message: err instanceof Error ? err.message : String(err) };
    }
  }
}
