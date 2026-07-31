import type { VerifyResponse } from '@passport/core';
import { KYAClient, type KYAClientConfig, type KYAOutcome } from './client.js';

export { KYAClient } from './client.js';
export type { KYAClientConfig, KYAOutcome, VerifyArgs } from './client.js';

export const PASSPORT_HEADER = 'x-passport';

export interface RequireKYAOptions<Ctx> extends KYAClientConfig {
  /** The action to authorize, e.g. "account.refill". */
  action: string;
  /** Amount in MINOR units for this request. */
  amount: (ctx: Ctx) => number | Promise<number>;
  currency?: string;
  /** Where to send blocked/anonymous traffic to get a passport. */
  onboardingUrl?: string;
}

/** The 403/40x body returned to blocked callers — this is the block page that turns rejected traffic into leads. */
export interface KYABlockBody {
  error: string;
  message: string;
  reason: string;
  onboarding_url: string;
}

export function blockBody(message: string, reason: string, onboardingUrl: string): KYABlockBody {
  return { error: 'KYA required', message, reason, onboarding_url: onboardingUrl };
}

export interface KYAContext {
  header(name: string): string | undefined;
  amount(): number | Promise<number>;
}

/**
 * Framework-agnostic core: resolves an outcome from a header-getter + amount.
 * Adapters (Hono/Express/Next) wrap this. Fails closed — a missing header,
 * a deny, or an unreachable passport all block.
 */
export async function evaluateRequest<Ctx>(
  ctx: Ctx,
  opts: RequireKYAOptions<Ctx>,
  header: (name: string) => string | undefined,
): Promise<{ allowed: false; status: number; body: KYABlockBody } | { allowed: true; response: VerifyResponse }> {
  const onboarding = opts.onboardingUrl ?? `${(opts.passportUrl ?? process.env.PASSPORT_URL ?? 'http://localhost:3000').replace(/\/$/, '')}/onboarding`;
  const assertion = header(PASSPORT_HEADER);
  if (!assertion) {
    return { allowed: false, status: 403, body: blockBody('This action requires a verified agent passport.', 'missing_passport', onboarding) };
  }
  const amount = await opts.amount(ctx);
  const client = new KYAClient(opts);
  const outcome: KYAOutcome = await client.verify({ assertion, action: opts.action, amount, currency: opts.currency });
  if (!outcome.ok) {
    return {
      allowed: false,
      status: outcome.status === 403 ? 403 : outcome.status,
      body: blockBody(outcome.message, outcome.reason, onboarding),
    };
  }
  return { allowed: true, response: outcome.response };
}

// --- Hono adapter ---------------------------------------------------------

/**
 * Hono middleware. ~10 lines to integrate:
 *
 *   app.post('/api/refill', requireKYA({ action: 'account.refill', amount: c => c.get('amountMinor') }), handler)
 *
 * On allow, the resolved verify response is stashed at `c.set('kya', response)`.
 */
export function requireKYA<Ctx extends HonoLikeContext = HonoLikeContext>(opts: RequireKYAOptions<Ctx>) {
  return async (c: Ctx, next: () => Promise<void>): Promise<Response | void> => {
    const result = await evaluateRequest(c, opts, (name) => c.req.header(name) ?? undefined);
    if (!result.allowed) {
      return c.json(result.body, result.status as 403);
    }
    c.set('kya', result.response);
    await next();
  };
}

/** Minimal shape of a Hono context we depend on (avoids a hard hono dependency in the type surface). */
export interface HonoLikeContext {
  req: { header(name: string): string | undefined; json(): Promise<unknown> };
  json(data: unknown, status?: number): Response;
  set(key: string, value: unknown): void;
  get(key: string): unknown;
}

// --- Express adapter ------------------------------------------------------

export interface ExpressLikeReq {
  header(name: string): string | undefined;
  get?(name: string): string | undefined;
  body?: unknown;
  kya?: VerifyResponse;
}
export interface ExpressLikeRes {
  status(code: number): ExpressLikeRes;
  json(data: unknown): unknown;
}

/**
 * Express middleware. On allow, attaches `req.kya`. `amount` receives the Express req.
 */
export function requireKYAExpress(opts: RequireKYAOptions<ExpressLikeReq>) {
  return async (req: ExpressLikeReq, res: ExpressLikeRes, next: (err?: unknown) => void): Promise<void> => {
    const result = await evaluateRequest(req, opts, (name) => req.header(name) ?? undefined);
    if (!result.allowed) {
      res.status(result.status).json(result.body);
      return;
    }
    req.kya = result.response;
    next();
  };
}

// --- Next.js (App Router) adapter ----------------------------------------

/**
 * For Next route handlers. Returns either a Response to short-circuit (block)
 * or the verify response to continue:
 *
 *   const gate = await guardKYA(req, { action, amount: () => 50000 });
 *   if (gate instanceof Response) return gate;
 *   // ...gate.chain is available
 */
export async function guardKYA(
  req: { headers: { get(name: string): string | null } },
  opts: RequireKYAOptions<unknown>,
): Promise<Response | VerifyResponse> {
  const result = await evaluateRequest(req, opts, (name) => req.headers.get(name) ?? undefined);
  if (!result.allowed) {
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { 'content-type': 'application/json' },
    });
  }
  return result.response;
}
